"use client"

import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { PageHeader } from "@/components/ui/page-header"
import { cn } from "@/lib/utils"
import { MailboxesTab } from "./mailboxes-tab"
import { TemplatesTab } from "./templates-tab"
import { LogTab } from "./log-tab"

const TABS = [
  ["mailboxes", "Mailboxes"],
  ["templates", "Templates"],
  ["log", "Delivery log"],
] as const

export default function EmailSettings({ canEdit }: { canEdit: boolean }) {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = (TABS.some(([k]) => k === params.get("tab")) ? params.get("tab") : "mailboxes") as (typeof TABS)[number][0]
  return (
    <div className="space-y-5">
      <Link href="/dashboard/settings" className="inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden="true" /> Settings
      </Link>
      <PageHeader title="Email" description="Who mail is sent from, what each email says, and whether it was delivered." />
      <nav role="tablist" aria-label="Email settings" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => router.replace(`${pathname}${k === "mailboxes" ? "" : `?tab=${k}`}`, { scroll: false })}
            className={cn("min-h-9 shrink-0 rounded-lg border px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === k ? "border-primary bg-primary text-primary-foreground" : "border-border/70 bg-card text-muted-foreground hover:bg-muted hover:text-foreground")}
          >
            {label}
          </button>
        ))}
      </nav>
      {tab === "mailboxes" && <MailboxesTab canEdit={canEdit} />}
      {tab === "templates" && <TemplatesTab canEdit={canEdit} />}
      {tab === "log" && <LogTab />}
    </div>
  )
}
