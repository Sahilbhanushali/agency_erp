import { appUrl, sendTemplate } from "@/lib/mail/send"

/**
 * Account emails. The wording lives in lib/mail/templates.ts and can be edited in
 * Settings → Email. These throw when nothing could be sent, so the caller can tell the
 * person ("invitation could not be emailed") instead of claiming it went out.
 */

export async function sendPasswordResetEmail(email: string, resetToken: string) {
  await sendTemplate({
    key: "auth.password_reset",
    to: [{ email }],
    vars: { resetUrl: appUrl(`/auth/reset-password?token=${encodeURIComponent(resetToken)}`), expiresIn: "1 hour" },
    throwOnFailure: true,
  })
}

export async function sendOnboardingInviteEmail(params: { email: string; name: string; role: string; token: string; actorId?: number | null }) {
  await sendTemplate({
    key: "auth.invite",
    to: [{ email: params.email, name: params.name }],
    vars: {
      name: params.name,
      email: params.email,
      role: params.role,
      setupUrl: appUrl(`/auth/setup-password?token=${encodeURIComponent(params.token)}`),
      expiresIn: "48 hours",
    },
    actorId: params.actorId,
    throwOnFailure: true,
  })
}

export async function sendWelcomeEmail(email: string, name: string) {
  await sendTemplate({
    key: "auth.welcome",
    to: [{ email, name }],
    vars: { name, signInUrl: appUrl("/auth/signin") },
    throwOnFailure: true,
  })
}
