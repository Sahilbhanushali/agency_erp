/**
 * The fields of a person that any screen may show next to their work: who they are and
 * what they do. Never contact, identity, bank or salary details — those belong to the HR
 * screens, which select them deliberately. Use this instead of `include: { user: true }`
 * (which returned every column, including the password hash).
 */
export const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  avatar: true,
  designation: true,
  department: true,
  isActive: true,
  role: { select: { id: true, name: true } },
} as const

/** A client as shown beside its projects and posts — no tax IDs, address or notes. */
export const CLIENT_SUMMARY_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  company: true,
  avatar: true,
  website: true,
  industry: true,
} as const
