import { NextResponse } from "next/server";
import { appUrl, sendTemplateInBackground } from "@/lib/mail/send";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { ContentStatus, WorkflowStage } from "@prisma/client";
import { requireSession } from "@/lib/api-auth";
import { assertPostAccess, workflowErrorResponse } from "@/lib/posts/workflow";
import { APP_BASE_URL } from "@/lib/utils"
import { clientIp } from "@/lib/rate-limit"

// Load the email template
const contentStatusSchema = z.object({
  contentStatus: z.nativeEnum(ContentStatus),
  feedback: z.string().optional(),
  contentApprovedAt: z.string().datetime().optional(),
  contentRejectedAt: z.string().datetime().optional(),
});

// Helper function to determine workflow stage based on content and design status
function determineWorkflowStage(
  contentStatus: ContentStatus,
  designStatus: string
): WorkflowStage {
  if (contentStatus === ContentStatus.PENDING_REVIEW) {
    return WorkflowStage.CONTENT_REVIEW;
  }
  
  if (contentStatus === ContentStatus.NEEDS_REVISION) {
    return WorkflowStage.CONTENT_REVIEW;
  }

  if (contentStatus === ContentStatus.NEEDS_MINOR_CHANGE) {
    return WorkflowStage.CONTENT_REVIEW;
  }
  
  if (contentStatus === ContentStatus.APPROVED || (contentStatus as any) === "C_APPROVED") {
    if (designStatus === "DRAFT" || designStatus === "SUBMITTED") {
      return WorkflowStage.DESIGN_PENDING;
    }
    if (designStatus === "APPROVED" || designStatus === "C_APPROVED") {
      return WorkflowStage.BOTH_APPROVED;
    }
  }
  
  if (contentStatus === ContentStatus.REJECTED) {
    return WorkflowStage.CONTENT_REVIEW;
  }
  
  return WorkflowStage.CONTENT_REVIEW;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
    // Permission depends on the requested change (decision vs. submission); checked
    // below once the body is parsed.
    const auth = await requireSession();
    if (!auth.ok) return auth.response;
    const session = auth.session;

  const { id: postId } = await params;

  if (!postId) {
    return NextResponse.json({ error: "Invalid post ID" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsedBody = contentStatusSchema.parse(body);

    // Require feedback for REJECTED, NEEDS_REVISION or NEEDS_MINOR_CHANGE content status updates
    if (["REJECTED", "NEEDS_REVISION", "NEEDS_MINOR_CHANGE"].includes(parsedBody.contentStatus)) {
      if (!parsedBody.feedback || !parsedBody.feedback.trim()) {
        console.warn(`[Content Status API] Feedback/Comment is required for ${parsedBody.contentStatus} updates`);
        return NextResponse.json(
          { error: `Comment is required for content status ${parsedBody.contentStatus.toLowerCase()}` },
          { status: 400 }
        );
      }
    }

    const post = await prisma.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        title: true,
        contentStatus: true,
        status: true,
        contentApprovedAt: true,
        contentRejectedAt: true,
        projectId: true,
        createdById: true,
        createdBy: { select: { email: true, name: true } },
        project: { select: { name: true } },
        assignedToId: true,
      },
    });

    // const contentWriter = await prisma.project.findUnique({
    //   where: { id: post.project.id },
    //   include: {
    //     assignedUsers: {
    //       include: {
    //         role: true, // 👈 include the role relation
    //       },
    //     },
    //   },
    // });

    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Deciding on copy is an approval; submitting or revising it is editing. Before,
    // posts:update + posts:status was enough to approve, which is how anybody could.
    // Scope matters too: the caller must be able to see this post.
    const isDecision = (["APPROVED", "REJECTED", "NEEDS_REVISION", "NEEDS_MINOR_CHANGE"] as string[]).includes(
      parsedBody.contentStatus,
    );
    try {
      await assertPostAccess(session, Number(session.user.id), postId, isDecision ? "approve" : "update");
    } catch (error) {
      return workflowErrorResponse(error);
    }
    // Published and cancelled posts are frozen.
    if (post.status === "POSTED" || post.status === "CANCELLED") {
      return NextResponse.json({ error: "Published and cancelled posts cannot change." }, { status: 409 });
    }

    if (post.contentStatus === parsedBody.contentStatus) {
      return NextResponse.json(
        { error: "Content status is already set to the requested value" },
        { status: 400 }
      );
    }

    const currentTime = new Date();
    const userId = parseInt(session.user.id, 10);
    const newWorkflowStage = determineWorkflowStage(parsedBody.contentStatus, post.status);

    const updateData: any = {
      contentStatus: parsedBody.contentStatus,
    };

    if (parsedBody.contentStatus === ContentStatus.APPROVED) {
      updateData.contentApprovedAt = parsedBody.contentApprovedAt
        ? new Date(parsedBody.contentApprovedAt)
        : currentTime;
      updateData.contentApprovedById = userId;
    } else if (
      parsedBody.contentStatus === ContentStatus.REJECTED ||
      parsedBody.contentStatus === ContentStatus.NEEDS_REVISION ||
      parsedBody.contentStatus === ContentStatus.NEEDS_MINOR_CHANGE
    ) {
      updateData.contentRejectedAt = parsedBody.contentRejectedAt
        ? new Date(parsedBody.contentRejectedAt)
        : currentTime;
      updateData.contentRejectedById = userId;
    }

    const taskLogData = {
      action: `CONTENT_${parsedBody.contentStatus}`,
      oldStatus: post.status,
      newStatus: post.status,
      oldValues: { contentStatus: post.contentStatus },
      newValues: { contentStatus: parsedBody.contentStatus },
      feedback: parsedBody.feedback || null,
      ipAddress: clientIp(req.headers) || null,
      userAgent: req.headers.get("user-agent") || null,
      postId: postId,
      userId: userId,
    };

    const activityTypeMap: { [key in ContentStatus]?: string } = {
      [ContentStatus.APPROVED]: "CONTENT_APPROVED",
      [ContentStatus.REJECTED]: "CONTENT_REJECTED",
      [ContentStatus.NEEDS_REVISION]: "CONTENT_NEEDS_REVISION",
      [ContentStatus.NEEDS_MINOR_CHANGE]: "CONTENT_NEEDS_MINOR_CHANGE",
      [ContentStatus.PENDING_REVIEW]: "CONTENT_SUBMITTED",
      [ContentStatus.RESUBMITTED]: "CONTENT_RESUBMITTED",
      [ContentStatus.DRAFT]: "POST_CREATED",
    };

    const userActivityData = {
      activityType: activityTypeMap[parsedBody.contentStatus] || "CONTENT_SUBMITTED",
      entityType: "Post",
      entityId: postId,
      description: `Content status changed to ${parsedBody.contentStatus} for post: ${post.title}`,
      metadata: {
        oldStatus: post.contentStatus,
        newStatus: parsedBody.contentStatus,
        oldWorkflowStage: "CONTENT_REVIEW",
        newWorkflowStage: newWorkflowStage,
        feedback: parsedBody.feedback || null,
      },
      ipAddress: clientIp(req.headers) || null,
      userAgent: req.headers.get("user-agent") || null,
      createdAt: currentTime,
      userId: userId,
      projectId: post.projectId,
    };

    const existingApprovalFlow = await prisma.approvalFlow.findFirst({
      where: {
        postId,
        flowType: "CONTENT",
      },
      orderBy: { createdAt: "desc" },
    });

    const approvalFlowData = {
      flowType: "CONTENT",
      status: parsedBody.contentStatus,
      feedback: parsedBody.feedback || null,
      reviewedAt: ([
        ContentStatus.APPROVED,
        ContentStatus.REJECTED,
        ContentStatus.NEEDS_REVISION,
        ContentStatus.NEEDS_MINOR_CHANGE,
      ] as ContentStatus[]).includes(parsedBody.contentStatus)
        ? currentTime
        : null,
      reviewedById: ([
        ContentStatus.APPROVED,
        ContentStatus.REJECTED,
        ContentStatus.NEEDS_REVISION,
        ContentStatus.NEEDS_MINOR_CHANGE,
      ] as ContentStatus[]).includes(parsedBody.contentStatus)
        ? userId
        : null,
      submittedById:
        parsedBody.contentStatus === ContentStatus.PENDING_REVIEW ? userId : existingApprovalFlow?.submittedById,
      submittedAt:
        parsedBody.contentStatus === ContentStatus.PENDING_REVIEW
          ? currentTime
          : existingApprovalFlow?.submittedAt,
      submissionCount: existingApprovalFlow
        ? existingApprovalFlow.submissionCount + (parsedBody.contentStatus === ContentStatus.RESUBMITTED ? 1 : 0)
        : 1,
      version: existingApprovalFlow ? existingApprovalFlow.version + 1 : 1,
      postId,
      assignedToId:
        ([ContentStatus.NEEDS_REVISION, ContentStatus.NEEDS_MINOR_CHANGE] as ContentStatus[]).includes(parsedBody.contentStatus)
          ? post.createdById
          : null,
      rejectionReason:
        ([
          ContentStatus.REJECTED,
          ContentStatus.NEEDS_REVISION,
          ContentStatus.NEEDS_MINOR_CHANGE,
        ] as ContentStatus[]).includes(parsedBody.contentStatus)
          ? parsedBody.feedback
          : null,
    };

    const approvalHistoryData = {
      action: parsedBody.contentStatus,
      fromStatus: post.contentStatus,
      toStatus: parsedBody.contentStatus,
      feedback: parsedBody.feedback || null,
      version: approvalFlowData.version,
      metadata: {
        oldStatus: post.contentStatus,
        newStatus: parsedBody.contentStatus,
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

    if (parsedBody.contentStatus === ContentStatus.NEEDS_REVISION || parsedBody.contentStatus === ContentStatus.NEEDS_MINOR_CHANGE) {
      nextAssigneeId = post.createdById;
      assignmentRole = "CONTENT_WRITER";
      assignmentStage = WorkflowStage.CONTENT_REVIEW;
    } else if (parsedBody.contentStatus === ContentStatus.APPROVED) {
      assignmentRole = "DESIGNER";
      assignmentStage = WorkflowStage.DESIGN_PENDING;
    }

    const result = await prisma.$transaction(async (tx: any) => {
      const updatedPost = await tx.post.update({
        where: { id: postId },
        data: updateData,
        select: {
          id: true,
          title: true,
          contentStatus: true,
          status: true,
          contentApprovedAt: true,
          contentRejectedAt: true,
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

      const contentWriterAssignment = await tx.postAssignment.findFirst({
        where: {
          postId,
          role: "CONTENT_WRITER",
          status: "ACTIVE",
        },
      });

      if (contentWriterAssignment) {
        await tx.postAssignment.update({
          where: { id: contentWriterAssignment.id },
          data: {
            status:
              parsedBody.contentStatus === ContentStatus.APPROVED
                ? "COMPLETED"
                : "ACTIVE",
            completedAt:
              parsedBody.contentStatus === ContentStatus.APPROVED
                ? currentTime
                : null,
            stage: newWorkflowStage,
          },
        });
      }

      if (nextAssigneeId && assignmentRole) {
        await tx.postAssignment.create({
          data: {
            postId,
            userId: nextAssigneeId,
            role: assignmentRole,
            stage: assignmentStage,
            status: "ACTIVE",
            assignedAt: currentTime,
          },
        });
      }

      if (parsedBody.feedback) {
        await tx.comment.create({
          data: {
            content: `Content Status ${parsedBody.contentStatus}: ${parsedBody.feedback}`,
            type: "CONTENT",
            postId: postId,
            userId: userId,
          },
        });

        await tx.userActivity.create({
          data: {
            activityType: "COMMENT_ADDED",
            entityType: "Post",
            entityId: postId,
            description: `Comment added for content status ${parsedBody.contentStatus} on post: ${post.title}`,
            metadata: {
              comment: `Content Status ${parsedBody.contentStatus}: ${parsedBody.feedback}`,
              status: parsedBody.contentStatus,
            },
            ipAddress: clientIp(req.headers) || null,
            userAgent: req.headers.get("user-agent") || null,
            createdAt: currentTime,
            userId: userId,
            projectId: post.projectId,
          },
        });

        if (post.createdById) {
          let title = "Content Status Updated";
          if (parsedBody.contentStatus === ContentStatus.REJECTED) {
            title = "Content Rejected";
          } else if (parsedBody.contentStatus === ContentStatus.NEEDS_REVISION) {
            title = "Content Needs Revision";
          } else if (parsedBody.contentStatus === ContentStatus.NEEDS_MINOR_CHANGE) {
            title = "Content Needs Minor Change";
          } else if (parsedBody.contentStatus === ContentStatus.APPROVED) {
            title = "Content Approved";
          }
          await tx.notification.create({
            data: {
              title,
              message: `Your content for "${post.title}" has been marked as ${parsedBody.contentStatus.toLowerCase()}. ${parsedBody.feedback}`,
              userId: post.createdById,
              isRead: false,
              link: `/dashboard/projects/posts/${post.id}`,
            },
          });
        }
      } else if (parsedBody.contentStatus === ContentStatus.APPROVED) {
        if (post.createdById) {
          await tx.notification.create({
            data: {
              title: "Content Approved",
              message: `Your content for "${post.title}" has been approved and moved to design stage.`,
              userId: post.createdById,
              isRead: false,
              link: `/dashboard/projects/posts/${post.id}`,
            },
          });
        }
      }

      return {
        updatedPost,
        taskLog,
        userActivity,
        approvalFlow,
        approvalHistory,
      };
    });

    // Content rejected / needs revision: email the writer who created the post.
    if (
      ([ContentStatus.REJECTED, ContentStatus.NEEDS_REVISION, ContentStatus.NEEDS_MINOR_CHANGE] as ContentStatus[]).includes(parsedBody.contentStatus) &&
      post.createdBy
    ) {
      sendTemplateInBackground({
        key: parsedBody.contentStatus === ContentStatus.REJECTED ? "post.rejected" : "post.changes_requested",
        to: [{ email: post.createdBy.email, name: post.createdBy.name }],
        actorId: userId,
        entity: { type: "Post", id: post.id },
        vars: {
          postTitle: post.title,
          projectName: post.project?.name ?? "",
          postUrl: appUrl(`/dashboard/projects/posts/${post.id}`),
          actorName: session.user.name ?? "A reviewer",
          reason: parsedBody.feedback || "No reason was given.",
        },
      });
    }

    return NextResponse.json({
      message: "Content status updated successfully",
      workflowStage: newWorkflowStage,
      ...result,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid request body", details: error.errors },
        { status: 400 }
      );
    }
    console.error("[Content Status API] Error updating content status:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
