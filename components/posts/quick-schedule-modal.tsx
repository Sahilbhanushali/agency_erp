"use client"

import type React from "react"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Clock } from "lucide-react"
import toast from "react-hot-toast"

interface QuickScheduleModalProps {
  postId: string
  currentSchedule?: string
  onScheduleUpdate: () => void
}

export function QuickScheduleModal({ postId, currentSchedule, onScheduleUpdate }: QuickScheduleModalProps) {
  const [scheduledAt, setScheduledAt] = useState(currentSchedule || "")
  const [isLoading, setIsLoading] = useState(false)
  const [isOpen, setIsOpen] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)

    try {
      const response = await fetch(`/api/posts/${postId}/schedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // datetime-local has no zone; convert in the browser so the server stores the
        // moment the person actually picked.
        body: JSON.stringify({ scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null }),
      })

      if (response.ok) {
        const result = await response.json().catch(() => ({}))
        toast.success(
          result.scheduled === false
            ? result.message ?? "Planned date saved"
            : scheduledAt
              ? "Post scheduled"
              : "Post unscheduled",
        )
        setIsOpen(false)
        onScheduleUpdate()
      } else {
        const errData = await response.json().catch(() => ({}))
        toast.error(errData.error || "Error updating schedule")
      }
    } catch (error) {
      console.error("Error:", error)
      toast.error("Error updating schedule")
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Clock className="mr-2 h-4 w-4" />
          {currentSchedule ? "Reschedule" : "Schedule"}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Schedule Post</DialogTitle>
          <DialogDescription>
            Choose when this post goes live. If every required approval is in, it is scheduled now; otherwise this saves the planned date and it is scheduled once approved.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="scheduledAt">Publish date &amp; time</Label>
            <Input
              id="scheduledAt"
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              min={new Date().toISOString().slice(0, 16)}
            />
          </div>
          <div className="flex justify-end space-x-2">
            <Button type="button" variant="outline" onClick={() => setIsOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              {isLoading ? "Saving..." : "Schedule"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
