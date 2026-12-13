import { NextRequest, NextResponse } from "next/server";
import { appUrl, sendTemplateInBackground } from "@/lib/mail/send";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PostStatus, WorkflowStage, ContentStatus } from "@prisma/client";
import { z } from "zod";
import { requireSession } from "@/lib/api-auth";
import { transitionPost, workflowErrorResponse } from "@/lib/posts/workflow";
import type { WorkflowAction } from "@/lib/posts/workflow-rules";

const STATUS_TO_ACTION: Partial<Record<PostStatus, WorkflowAction>> = {
  SUBMITTED: "SUBMIT",
  RESUBMITTED: "SUBMIT",
  APPROVED: "APPROVE",
  REJECTED: "REJECT",
  NEEDS_MINOR_CHANGE: "REQUEST_CHANGES",
};
import { APP_BASE_URL } from "@/lib/utils"
import { clientIp } from "@/lib/rate-limit"

const designerHeadApprovalSchema = z.object({
  designerHeadApproval: z.nativeEnum(PostStatus),
  expectedVersion: z.coerce.number().int().positive().optional(),
  feedback: z.string().optional(),
  approvedAt: z.string().datetime().optional(),
  rejectedAt: z.string().datetime().optional(),
  scheduledAt: z.string().datetime().optional(),
  postedAt: z.string().datetime().optional(),
});

function determineWorkflowStage(
  designStatus: PostStatus,
  contentStatus: ContentStatus
): WorkflowStage {
  if (designStatus === PostStatus.SUBMITTED) {
    return WorkflowStage.DESIGN_REVIEW;
  }
  if (designStatus === PostStatus.REJECTED || designStatus === PostStatus.NEEDS_MINOR_CHANGE) {
    return WorkflowStage.DESIGN_PENDING;
  }
  if (designStatus === PostStatus.RESUBMITTED) {
    return WorkflowStage.DESIGN_REVIEW;
  }
  if (designStatus === PostStatus.APPROVED || (designStatus as any) === "C_APPROVED") {
    if (contentStatus === ContentStatus.APPROVED) {
      return WorkflowStage.BOTH_APPROVED;
    }
    return WorkflowStage.DESIGN_REVIEW;
  }
  if (designStatus === PostStatus.SCHEDULED) {
    return WorkflowStage.SCHEDULED;
  }
  if (designStatus === PostStatus.POSTED) {
    return WorkflowStage.PUBLISHED;
  }
  if (designStatus === PostStatus.DRAFT) {
    return WorkflowStage.DESIGN_IN_PROGRESS;
  }
  return WorkflowStage.DESIGN_PENDING;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  console.log(`[Team Lead Approval API] Received PATCH request for post ID: ${id}`);

  try {
    if (!prisma) {
      console.error("[Team Lead Approval API] Prisma client not initialized");
      return NextResponse.json(
        { error: "Database not available" },
        { status: 503 }
      );
    }

    // The workflow engine authorizes each transition (posts:approve for a decision,
    // posts:update to submit) together with the caller's scope over the post.
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const session = auth.session;

    if (!id) {
      console.warn("[Team Lead Approval API] Invalid post ID provided");
      return NextResponse.json({ error: "Invalid post ID" }, { status: 400 });
    }

    let body: any = {};
    try {
      const contentType = request.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        try {
          body = await request.json();
        } catch (err) {
          console.error("[Team Lead Approval API] Invalid JSON body:", err);
          return NextResponse.json(
            { error: "Invalid JSON in request body" },
            { status: 400 }
          );
        }
      } else if (contentType.includes("multipart/form-data")) {
        try {
          const formData = await request.formData();
          body = Object.fromEntries(formData.entries());
        } catch (err) {
          console.error("[Team Lead Approval API] Invalid form-data body:", err);
          return NextResponse.json(
            { error: "Invalid form-data in request body" },
            { status: 400 }
          );
        }
      } else {
        return NextResponse.json(
          { error: "Unsupported content type" },
          { status: 415 }
        );
      }
    } catch (error) {
      console.error("[Team Lead Approval API] Failed to parse request body:", error);
      return NextResponse.json(
        { error: "Invalid JSON in request body" },
        { status: 400 }
      );
    }

    const parsedBody = designerHeadApprovalSchema.safeParse(body);
    if (!parsedBody.success) {
      console.warn(
        "[Team Lead Approval API] Invalid request body:",
        parsedBody.error.errors
      );
      return NextResponse.json(
        { error: "Invalid request body", details: parsedBody.error.errors },
        { status: 400 }
      );
    }

    const { designerHeadApproval, feedback, approvedAt, rejectedAt } =
      parsedBody.data;

    if (!Object.values(PostStatus).includes(designerHeadApproval)) {
      console.warn(`[Team Lead Approval API] Invalid status: ${designerHeadApproval}`);
      return NextResponse.json(
        {
          error: `Status must be one of: ${Object.values(PostStatus).join(", ")}`,
        },
        { status: 400 }
      );
    }

const post = await prisma.post.findUnique({
      where: { id: id },
      include: {
        project: true,
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
            role: { select: { name: true } }, // Include role details
          },
        },
      },
    });
    console.log(post,'postssss')

    const projectManager = await prisma.project.findUnique({
      where: { id: post.project.id },
      include: {
        assignedUsers: {
          include: {
            role: true, // 👈 include the role relation
          },
        },
      },
    });

    if (!post) {
      console.warn(`[Team Lead Approval API] Post not found: ${id}`);
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    if (designerHeadApproval === PostStatus.RESUBMITTED && post.designerHeadApproval !== PostStatus.REJECTED && post.designerHeadApproval !== PostStatus.NEEDS_MINOR_CHANGE) {
      console.warn(
        `[Team Lead Approval API] Cannot set RESUBMITTED status on post with status: ${post.designerHeadApproval}`
      );
      return NextResponse.json(
        { error: "Can only resubmit a post that is in REJECTED or NEEDS_MINOR_CHANGE status" },
        { status: 400 }
      );
    }

    // Validate REJECTED or NEEDS_MINOR_CHANGE status
    if (([PostStatus.REJECTED, PostStatus.NEEDS_MINOR_CHANGE] as PostStatus[]).includes(designerHeadApproval) && post.status === PostStatus.DRAFT) {
      console.warn(
        `[Team Lead Approval API] Cannot reject post when design is in status: ${post.status}`
      );
      return NextResponse.json(
        { error: "Cannot reject or request minor changes for a design that is in Draft status." },
        { status: 400 }
      );
    }

    if ((designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) && !feedback) {
      console.warn("[Team Lead Approval API] Feedback is required for REJECTED or NEEDS_MINOR_CHANGE status");
      return NextResponse.json(
        { error: "Feedback is required for rejected or needs minor change posts" },
        { status: 400 }
      );
    }

    const currentTime = new Date();
    const userId = parseInt(session.user.id, 10);
    const oldPost = { ...post };

    const newWorkflowStage = determineWorkflowStage(designerHeadApproval, post.contentStatus);

    // Status, the designerHeadApproval mirror and the decision timestamps change only
    // through the workflow engine. It refuses illegal moves (e.g. straight to SCHEDULED
    // or POSTED, or C_APPROVED, which only the client can give) and duplicates.
    const action = STATUS_TO_ACTION[designerHeadApproval];
    if (!action) {
      return NextResponse.json(
        {
          error:
            designerHeadApproval === PostStatus.C_APPROVED
              ? "Client approval is recorded by the client through their share link."
              : `A post cannot be moved to ${designerHeadApproval} from the approval screen.`,
        },
        { status: 409 },
      );
    }
    try {
      await transitionPost({
        postId: id,
        action,
        actor: { type: "USER", session, userId },
        reason: feedback ?? null,
        expectedVersion: parsedBody.data.expectedVersion,
      });
    } catch (error) {
      return workflowErrorResponse(error);
    }

    // The existing rule that approving the post also approves its copy.
    const updateData: any = {};
    if (designerHeadApproval === PostStatus.APPROVED) {
      updateData.contentStatus = ContentStatus.APPROVED;
      updateData.contentApprovedAt = currentTime;
      updateData.contentApprovedById = userId;
    }
      let usersToNotify: { id: number; email: string | null; name: string | null }[] = [];

    const taskLogData = {
      action: `DESIGNER_HEAD_${designerHeadApproval}`,
      oldStatus: post.designerHeadApproval,
      newStatus: designerHeadApproval,
      oldValues: { designerHeadApproval: post.designerHeadApproval },
      newValues: { designerHeadApproval },
      feedback: feedback || null,
      ipAddress:
        clientIp(request.headers) || null,
      userAgent: request.headers.get("user-agent") || null,
      postId: id,
      userId: userId,
    };

    const activityTypeMap: { [key in PostStatus]?: any } = {
      [PostStatus.APPROVED]: "DESIGNER_HEAD_APPROVED",
      [PostStatus.C_APPROVED]: "DESIGNER_HEAD_APPROVED",
      [PostStatus.REJECTED]: "DESIGNER_HEAD_REJECTED",
      [PostStatus.NEEDS_MINOR_CHANGE]: "DESIGNER_HEAD_NEEDS_MINOR_CHANGE",
    };

    const userActivityData = {
      activityType: activityTypeMap[designerHeadApproval] || "DESIGNER_HEAD_REJECTED",
      entityType: "Post",
      entityId: id,
      description: `Team Lead approval status changed to ${designerHeadApproval} for post: ${post.title}`,
      metadata: {
        oldStatus: post.designerHeadApproval,
        newStatus: designerHeadApproval,
        oldWorkflowStage: "DESIGN_REVIEW",
        newWorkflowStage: newWorkflowStage,
        feedback: feedback || null,
      },
      ipAddress:
        clientIp(request.headers) || null,
      userAgent: request.headers.get("user-agent") || null,
      createdAt: currentTime,
      userId: userId,
      projectId: post.projectId,
    };

    const existingApprovalFlow = await prisma.approvalFlow.findFirst({
      where: {
        postId: id,
        flowType: "DESIGNER_HEAD",
      },
      orderBy: { createdAt: "desc" },
    });

    const approvalFlowData = {
      flowType: "DESIGNER_HEAD",
      status: designerHeadApproval,
      feedback: feedback || null,
      reviewedAt: ([PostStatus.APPROVED, PostStatus.REJECTED, PostStatus.NEEDS_MINOR_CHANGE] as PostStatus[]).includes(designerHeadApproval)
        ? currentTime
        : null,
      reviewedById: ([PostStatus.APPROVED, PostStatus.REJECTED, PostStatus.NEEDS_MINOR_CHANGE] as PostStatus[]).includes(designerHeadApproval)
        ? userId
        : null,
      submittedById:
        designerHeadApproval === PostStatus.SUBMITTED || designerHeadApproval === PostStatus.RESUBMITTED
          ? userId
          : existingApprovalFlow?.submittedById,
      submittedAt:
        designerHeadApproval === PostStatus.SUBMITTED || designerHeadApproval === PostStatus.RESUBMITTED
          ? currentTime
          : existingApprovalFlow?.submittedAt,
      submissionCount: existingApprovalFlow
        ? existingApprovalFlow.submissionCount +
          (designerHeadApproval === PostStatus.RESUBMITTED ? 1 : 0)
        : 1,
      version: existingApprovalFlow ? existingApprovalFlow.version + 1 : 1,
      postId: id,
      assignedToId:
        (designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) ? post.assignedToId : null,
      rejectionReason:
        (designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) ? feedback : null,
    };

    const approvalHistoryData = {
      action: designerHeadApproval,
      fromStatus: post.designerHeadApproval,
      toStatus: designerHeadApproval,
      feedback: feedback || null,
      version: approvalFlowData.version,
      metadata: {
        oldStatus: post.designerHeadApproval,
        newStatus: designerHeadApproval,
        workflowStage: newWorkflowStage,
        reviewedBy: session.user.name,
      },
      createdAt: currentTime,
      approvalFlowId: "",
      performedById: userId,
    };

    let nextAssigneeId: number | null = null;
    let assignmentRole = "";
    let assignmentStage = newWorkflowStage;

    if (designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) {
      nextAssigneeId = post.assignedToId;
      assignmentRole = "DESIGNER";
      assignmentStage = WorkflowStage.DESIGN_PENDING;
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const updatedPost = await tx.post.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          title: true,
          designerHeadApproval: true,
          contentStatus: true,
          designApprovedAt: true,
          designRejectedAt: true,
          status: true,
        },
      });

      const taskLog = await tx.taskLog.create({
        data: taskLogData,
      });

      const userActivity = await tx.userActivity.create({
        data: userActivityData,
      });

      const approvalFlow = await tx.approvalFlow.create({
        data: approvalFlowData,
      });

      const approvalHistory = await tx.approvalHistory.create({
        data: {
          ...approvalHistoryData,
          approvalFlowId: approvalFlow.id,
        },
      });

      const designerAssignment = await tx.postAssignment.findFirst({
        where: {
          postId: id,
          role: "DESIGNER",
          status: "ACTIVE",
        },
      });

      if (designerAssignment) {
        await tx.postAssignment.update({
          where: { id: designerAssignment.id },
          data: {
            status:
              designerHeadApproval === PostStatus.APPROVED ? "COMPLETED" : "ACTIVE",
            completedAt:
              designerHeadApproval === PostStatus.APPROVED ? currentTime : null,
            stage: newWorkflowStage,
          },
        });
      }

      if (nextAssigneeId && assignmentRole) {
        await tx.postAssignment.create({
          data: {
            postId: id,
            userId: nextAssigneeId,
            role: assignmentRole,
            stage: assignmentStage,
            status: "ACTIVE",
            assignedAt: currentTime,
          },
        });
      }

      if ((designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) && feedback) {
        const pendingAttachments = await tx.approvalAttachment.findMany({
          where: {
            approvalFlow: {
              postId: id,
              flowType: "DESIGNER_HEAD",
            },
            type: "AUDIO",
          },
          orderBy: { uploadedAt: "desc" },
        });

        const commentContent = pendingAttachments.length > 0
          ? `${feedback}\n\n🎙️ Audio feedback attached (${pendingAttachments.length} file(s))`
          : feedback;

        await tx.comment.create({
          data: {
            content: commentContent,
            type: "DESIGNER_HEAD",
            postId: id,
            userId: userId,
          },
        });

        await tx.userActivity.create({
          data: {
            activityType: "COMMENT_ADDED",
            entityType: "Post",
            entityId: id,
            description: `Comment added for Team Lead approval status ${designerHeadApproval} on post: ${post.title}`,
            metadata: {
              oldStatus: post.designerHeadApproval,
              newStatus: designerHeadApproval,
              hasAudioAttachment: pendingAttachments.length > 0,
              audioAttachments: pendingAttachments.map((a: any) => ({
                id: a.id,
                url: a.url,
                filename: a.filename,
              })),
            },
            ipAddress: clientIp(request.headers) || null,
            userAgent: request.headers.get("user-agent") || null,
            createdAt: currentTime,
            userId: userId,
            projectId: post.projectId,
          },
        });
      }

usersToNotify = [];

// 1️⃣ Check the user assigned to the post
if (post.assignedTo) {
  usersToNotify.push(post.assignedTo);
}

// 2️⃣ Also check assigned project users who have "Social Media Manager" role
const socialMediaManagers = projectManager.assignedUsers.filter(
  (user: any) => user.role?.name === "Social Media Manager" 
);
console.log(socialMediaManagers,"wowowo")

usersToNotify.push(...socialMediaManagers);

// 3️⃣ (Optional) Remove duplicates if any
usersToNotify = usersToNotify.filter(
  (user, index, self) => index === self.findIndex((u) => u.id === user.id)
);

console.log("Users to notify (Social Media Manager only):", usersToNotify);

      const notificationData = usersToNotify.map((user) => ({
        title: `Post: ${post.title}`,
        message: `The post "${post.title}" Team Lead approval has been "${designerHeadApproval}" by ${session.user.name}. ${feedback ? `Feedback: ${feedback}` : ""}`,
        userId: user.id,
        isRead: false,
        link: `/dashboard/projects/posts/${post.id}`,
        createdAt: currentTime,
      }));

      await tx.notification.createMany({
        data: notificationData,
      });

      return {
        updatedPost,
        taskLog,
        userActivity,
        approvalFlow,
        approvalHistory,
      };
    });

    // Design head sent it back: email the people notified above.
    if ((designerHeadApproval === PostStatus.REJECTED || designerHeadApproval === PostStatus.NEEDS_MINOR_CHANGE) && post.assignedTo) {
      sendTemplateInBackground({
        key: designerHeadApproval === PostStatus.REJECTED ? "post.rejected" : "post.changes_requested",
        to: usersToNotify.map((u) => ({ email: u.email, name: u.name })),
        actorId: userId,
        entity: { type: "Post", id: post.id },
        vars: {
          postTitle: post.title,
          projectName: post.project?.name ?? "",
          postUrl: appUrl(`/dashboard/projects/posts/${post.id}`),
          actorName: session.user.name ?? "The design head",
          reason: feedback || "No reason was given.",
        },
      });
    }


    console.log(
      `[Team Lead Approval API] Updated post ${id}: designerHeadApproval=${designerHeadApproval}, workflow stage=${newWorkflowStage}`
    );
    return NextResponse.json({
      message: "Team Lead approval updated successfully",
      workflowStage: newWorkflowStage,
      ...result,
    });
  } catch (error: any) {
    console.error("[Team Lead Approval API] Error updating post Team Lead approval:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
