"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { LoadError } from "@/components/load-error";
import { jsonFetcher } from "@/lib/fetcher";
import { useEffect, useState, useMemo, useRef } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Target,
  Plus,
  Search,
  Filter,
  DollarSign,
  TrendingUp,
  Award,
  CheckCircle2,
  Calendar,
  Phone,
  Mail,
  Building,
  User,
  ArrowRight,
  MoreHorizontal,
  Trash2,
  Edit,
  ExternalLink,
  MessageSquare,
  Sparkles,
  Kanban,
  Table as TableIcon,
  XCircle,
  Clock,
  Briefcase,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/ui/empty-state";
import DeleteConfirmationDialog from "@/components/dialogs/DeleteConfirmationDialog";
import { PaginationBar, type PageInfo } from "@/components/pagination-bar";

const SEARCH_DELAY_MS = 300;

export type LeadStatus =
  | "NEW"
  | "CONTACTED"
  | "QUALIFIED"
  | "PROPOSAL_SENT"
  | "WON"
  | "LOST";

interface Lead {
  id: string;
  title: string;
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  source?: string | null;
  status: LeadStatus;
  estimatedValue?: number | string | null;
  currency: string;
  assignedToId?: number | null;
  assignedTo?: { id: number; name: string; email: string; avatar?: string } | null;
  notes?: string | null;
  requirements?: string | null;
  nextFollowUp?: string | null;
  convertedToClientId?: string | null;
  convertedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  activities?: Array<{
    id: string;
    type: string;
    content: string;
    createdAt: string;
  }>;
}

const PIPELINE_COLUMNS: Array<{
  id: LeadStatus;
  title: string;
  color: string;
  badgeVariant: "neutral" | "info" | "warning" | "purple" | "success" | "destructive";
}> = [
  { id: "NEW", title: "New Inquiries", color: "border-neutral-300 text-neutral-700 dark:text-neutral-300", badgeVariant: "neutral" },
  { id: "CONTACTED", title: "Contacted", color: "border-sky-300 text-sky-700 dark:text-sky-300", badgeVariant: "info" },
  { id: "QUALIFIED", title: "Qualified", color: "border-amber-300 text-amber-700 dark:text-amber-300", badgeVariant: "warning" },
  { id: "PROPOSAL_SENT", title: "Proposal Sent", color: "border-purple-300 text-purple-700 dark:text-purple-300", badgeVariant: "purple" },
  { id: "WON", title: "Closed Won", color: "border-emerald-300 text-emerald-700 dark:text-emerald-300", badgeVariant: "success" },
  { id: "LOST", title: "Closed Lost", color: "border-rose-300 text-rose-700 dark:text-rose-300", badgeVariant: "destructive" },
];

// Throws on non-2xx, so a failed load is an error state, not an empty list.
const fetcher = (url: string) => jsonFetcher(url);

export default function LeadsPage() {
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [search, setSearch] = useState("");
  const [selectedAssignee, setSelectedAssignee] = useState("ALL");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isConvertOpen, setIsConvertOpen] = useState(false);
  const [createProjectOnConvert, setCreateProjectOnConvert] = useState(true);
  const [activityNote, setActivityNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Form state for creating lead
  const [newLead, setNewLead] = useState({
    title: "",
    name: "",
    company: "",
    email: "",
    phone: "",
    source: "INBOUND",
    status: "NEW",
    estimatedValue: "",
    currency: "INR",
    assignedToId: "",
    notes: "",
    requirements: "",
    nextFollowUp: "",
  });

  // Edit lead state
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [editFormData, setEditFormData] = useState({
    title: "",
    name: "",
    company: "",
    email: "",
    phone: "",
    source: "INBOUND",
    status: "NEW" as LeadStatus,
    estimatedValue: "",
    currency: "INR",
    assignedToId: "",
    notes: "",
    requirements: "",
    nextFollowUp: "",
  });
  const [isUpdatingLead, setIsUpdatingLead] = useState(false);

  // Delete lead confirmation state
  const [leadToDelete, setLeadToDelete] = useState<{ id: string; title: string } | null>(null);
  const [isDeletingLead, setIsDeletingLead] = useState(false);

  // Drag-and-drop state for Kanban pipeline
  const isDraggingRef = useRef(false);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<LeadStatus | null>(null);

  // The table pages on the server, searching and filtering there too. The Kanban board
  // needs every lead to fill its columns, so it reads the whole list and filters here.
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(t);
  }, [search]);

  const leadsUrl =
    viewMode === "table"
      ? `/api/leads?${new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
          assignedToId: selectedAssignee,
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
        })}`
      : "/api/leads";

  const { data, error: leadsError, mutate, isLoading } = useSWR<{
    leads: Lead[];
    metrics: {
      totalLeads: number;
      pipelineValue: number;
      wonValue: number;
      wonCount: number;
      winRate: number;
    };
  } & Partial<PageInfo>>(leadsUrl, fetcher, { revalidateOnFocus: true, keepPreviousData: true });

  const { data: usersData = [] } = useSWR<any[]>("/api/users", fetcher);

  const leads = useMemo(() => data?.leads || [], [data]);
  const metrics = data?.metrics || {
    totalLeads: 0,
    pipelineValue: 0,
    wonValue: 0,
    wonCount: 0,
    winRate: 0,
  };

  // A delete can leave the table past its last page: step back to the last one.
  useEffect(() => {
    if (viewMode === "table" && data?.totalPages && data.leads.length === 0 && page > data.totalPages) setPage(data.totalPages);
  }, [viewMode, data, page]);

  // Filter leads (Kanban only: the table arrives already filtered by the server)
  const filteredLeads = useMemo(() => {
    if (viewMode === "table") return leads;
    return leads.filter((lead) => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesTitle = lead.title?.toLowerCase().includes(q);
        const matchesName = lead.name?.toLowerCase().includes(q);
        const matchesCompany = lead.company?.toLowerCase().includes(q);
        const matchesEmail = lead.email?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesName && !matchesCompany && !matchesEmail) {
          return false;
        }
      }

      if (selectedAssignee !== "ALL") {
        if (String(lead.assignedToId) !== selectedAssignee) {
          return false;
        }
      }

      return true;
    });
  }, [leads, search, selectedAssignee, viewMode]);

  const formatCurrency = (amount?: number | string | null, currency = "INR") => {
    if (!amount) return "₹0";
    const num = Number(amount);
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(num);
  };

  const handleCreateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLead.title || !newLead.name) {
      toast.error("Lead title and contact name are required");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newLead),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to create lead");

      toast.success("Lead created successfully");
      setIsCreateOpen(false);
      setNewLead({
        title: "",
        name: "",
        company: "",
        email: "",
        phone: "",
        source: "INBOUND",
        status: "NEW",
        estimatedValue: "",
        currency: "INR",
        assignedToId: "",
        notes: "",
        requirements: "",
        nextFollowUp: "",
      });
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to create lead");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStatusChange = async (leadId: string, newStatus: LeadStatus) => {
    const currentLead = leads.find((l) => l.id === leadId);
    if (!currentLead || currentLead.status === newStatus) return;

    // Optimistically update local SWR state
    const previousData = data;
    if (data) {
      mutate(
        {
          ...data,
          leads: data.leads.map((item) =>
            item.id === leadId ? { ...item, status: newStatus } : item
          ),
        },
        false
      );
    }

    try {
      const res = await fetch(`/api/leads/${leadId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Could not update stage");
      }

      toast.success(`Moved to ${newStatus.replace(/_/g, " ")}`);
      mutate();
      if (selectedLead?.id === leadId) {
        setSelectedLead((prev) => (prev ? { ...prev, status: newStatus } : null));
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update stage");
      // Rollback to previous data on failure
      if (previousData) {
        mutate(previousData, false);
      } else {
        mutate();
      }
    }
  };

  const handleDragStart = (e: React.DragEvent, leadId: string) => {
    isDraggingRef.current = true;
    e.dataTransfer.setData("text/plain", leadId);
    e.dataTransfer.effectAllowed = "move";
    setDraggedLeadId(leadId);
  };

  const handleDragEnd = () => {
    setDraggedLeadId(null);
    setDragOverColumn(null);
    setTimeout(() => {
      isDraggingRef.current = false;
    }, 150);
  };

  const handleDragOver = (e: React.DragEvent, status: LeadStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverColumn !== status) {
      setDragOverColumn(status);
    }
  };

  const handleDragLeave = (e: React.DragEvent, status: LeadStatus) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverColumn === status) {
      setDragOverColumn(null);
    }
  };

  const handleDrop = (e: React.DragEvent, targetStatus: LeadStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    const leadId = e.dataTransfer.getData("text/plain") || draggedLeadId;
    if (!leadId) return;
    setDraggedLeadId(null);
    handleStatusChange(leadId, targetStatus);
  };

  const handleAddActivityNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || !activityNote.trim()) return;

    try {
      const res = await fetch(`/api/leads/${selectedLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newActivityNote: activityNote.trim() }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error("Failed to add note");

      toast.success("Activity note added");
      setActivityNote("");
      setSelectedLead(body);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to log note");
    }
  };

  const handleConvertLead = async () => {
    if (!selectedLead) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/leads/${selectedLead.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createProject: createProjectOnConvert,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Failed to convert lead");

      toast.success(`Successfully converted to Client "${body.client.name}"!`);
      setIsConvertOpen(false);
      setSelectedLead(body.lead);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to convert lead");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenEdit = (lead: Lead) => {
    setEditingLead(lead);
    setEditFormData({
      title: lead.title || "",
      name: lead.name || "",
      company: lead.company || "",
      email: lead.email || "",
      phone: lead.phone || "",
      source: lead.source || "INBOUND",
      status: lead.status || "NEW",
      estimatedValue: lead.estimatedValue ? String(lead.estimatedValue) : "",
      currency: lead.currency || "INR",
      assignedToId: lead.assignedToId ? String(lead.assignedToId) : "",
      notes: lead.notes || "",
      requirements: lead.requirements || "",
      nextFollowUp: lead.nextFollowUp ? lead.nextFollowUp.split("T")[0] : "",
    });
  };

  const handleUpdateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLead) return;
    if (!editFormData.title.trim() || !editFormData.name.trim()) {
      toast.error("Lead title and contact name are required");
      return;
    }

    setIsUpdatingLead(true);
    try {
      const res = await fetch(`/api/leads/${editingLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editFormData),
      });
      const updated = await res.json();
      if (!res.ok) throw new Error(updated.error || "Failed to update lead");

      toast.success("Lead updated successfully");
      if (selectedLead?.id === editingLead.id) {
        setSelectedLead(updated);
      }
      setEditingLead(null);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to update lead");
    } finally {
      setIsUpdatingLead(false);
    }
  };

  const confirmDeleteLead = async () => {
    if (!leadToDelete) return;
    setIsDeletingLead(true);
    try {
      const res = await fetch(`/api/leads/${leadToDelete.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not delete lead");

      toast.success("Lead deleted successfully");
      if (selectedLead?.id === leadToDelete.id) {
        setSelectedLead(null);
      }
      setLeadToDelete(null);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to delete lead");
    } finally {
      setIsDeletingLead(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Target className="size-6 text-primary" aria-hidden="true" />
            Leads Pipeline
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage inquiries, sales pipeline, proposal stages, and deal conversions.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="flex rounded-lg border border-border bg-muted p-1">
            <Button
              variant={viewMode === "kanban" ? "default" : "ghost"}
              size="sm"
              onClick={() => setViewMode("kanban")}
              className="gap-1.5"
            >
              <Kanban className="size-3.5" />
              Pipeline
            </Button>
            <Button
              variant={viewMode === "table" ? "default" : "ghost"}
              size="sm"
              onClick={() => setViewMode("table")}
              className="gap-1.5"
            >
              <TableIcon className="size-3.5" />
              Table
            </Button>
          </div>
          <Button onClick={() => setIsCreateOpen(true)} className="gap-1.5">
            <Plus className="size-4" />
            New Lead
          </Button>
        </div>
      </div>

      {/* KPI Pipeline Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4 bg-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Total Inquiries</p>
            <Target className="size-4 text-primary" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {metrics.totalLeads}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Across all stages</p>
        </Card>

        <Card className="p-4 bg-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Pipeline Value</p>
            <TrendingUp className="size-4 text-sky-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {formatCurrency(metrics.pipelineValue)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Active deal value</p>
        </Card>

        <Card className="p-4 bg-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Closed Won Deals</p>
            <Award className="size-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {formatCurrency(metrics.wonValue)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{metrics.wonCount} deals closed</p>
        </Card>

        <Card className="p-4 bg-card">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-muted-foreground">Win Rate</p>
            <CheckCircle2 className="size-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {metrics.winRate}%
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Conversion effectiveness</p>
        </Card>
      </div>

      {/* Search & Filter Toolbar */}
      <Card>
        <CardContent className="p-3">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search leads by deal, contact, company, or email"
                placeholder="Search leads by deal, contact, company, or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <Select value={selectedAssignee} onValueChange={(v) => { setSelectedAssignee(v); setPage(1); }}>
                <SelectTrigger aria-label="Assigned Rep" className="w-[180px] h-9 text-xs">
                  <User className="size-3.5 mr-1.5 text-muted-foreground" />
                  <SelectValue placeholder="Assigned Rep" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Sales Reps</SelectItem>
                  {usersData.map((u: any) => (
                    <SelectItem key={u.id} value={String(u.id)}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Content: Pipeline Kanban vs Table */}
      {leadsError && !data ? (
        <LoadError what="leads" error={leadsError} onRetry={() => mutate()} />
      ) : isLoading && !data ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3 xl:grid-cols-6" aria-busy="true" aria-label="Loading leads">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      ) : viewMode === "kanban" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 overflow-x-auto pb-4">
          {PIPELINE_COLUMNS.map((col) => {
            const columnLeads = filteredLeads.filter((l) => l.status === col.id);
            const columnTotal = columnLeads.reduce(
              (acc, l) => acc + Number(l.estimatedValue || 0),
              0
            );

            return (
              <div
                key={col.id}
                onDragOver={(e) => handleDragOver(e, col.id)}
                onDragLeave={(e) => handleDragLeave(e, col.id)}
                onDrop={(e) => handleDrop(e, col.id)}
                className={`flex flex-col rounded-xl border p-2.5 min-w-[240px] transition-all duration-150 ${
                  dragOverColumn === col.id
                    ? "border-primary/80 bg-primary/5 ring-2 ring-primary/20 shadow-inner"
                    : "border-border/80 bg-muted/30"
                }`}
              >
                {/* Column Header */}
                <div className="flex items-center justify-between pb-2 mb-2 border-b border-border/60">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-foreground truncate">
                      {col.title}
                    </span>
                    <Badge variant={col.badgeVariant} className="text-xs px-1.5 py-0 tabular-nums">
                      {columnLeads.length}
                    </Badge>
                  </div>
                  {columnTotal > 0 && (
                    <span className="text-xs font-medium text-muted-foreground tabular-nums">
                      {formatCurrency(columnTotal)}
                    </span>
                  )}
                </div>

                {/* Column Cards */}
                <div className="space-y-2.5 flex-1 min-h-[200px]">
                  {columnLeads.length === 0 ? (
                    <div
                      className={`h-28 flex items-center justify-center rounded-lg border border-dashed text-xs transition-colors ${
                        dragOverColumn === col.id
                          ? "border-primary text-primary font-medium bg-primary/10"
                          : "border-border/60 text-muted-foreground/60"
                      }`}
                    >
                      {dragOverColumn === col.id ? "Drop lead here" : "Empty stage"}
                    </div>
                  ) : (
                    columnLeads.map((lead) => (
                      <Card
                        key={lead.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, lead.id)}
                        onDragEnd={handleDragEnd}
                        className={`p-3 bg-card hover:border-primary/40 transition-all cursor-grab active:cursor-grabbing shadow-sm relative group select-none ${
                          draggedLeadId === lead.id
                            ? "opacity-40 scale-[0.98] ring-2 ring-primary/40 shadow-none"
                            : "hover:shadow-md"
                        }`}
                        onClick={() => {
                          if (isDraggingRef.current) return;
                          setSelectedLead(lead);
                        }}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <h4 className="text-xs font-semibold text-foreground line-clamp-1 group-hover:text-primary transition-colors flex-1">
                            {lead.title}
                          </h4>
                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                          >
                            <Badge variant="neutral" className="text-xs px-1.5 py-0 font-mono">
                              {lead.source || "INBOUND"}
                            </Badge>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-xs" className="size-5 p-0 hover:bg-muted" aria-label="Lead actions">
                                  <MoreHorizontal className="size-3" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44 text-xs">
                                <DropdownMenuItem onClick={() => setSelectedLead(lead)}>
                                  View Quick Details
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                                  <Link href={`/dashboard/leads/${lead.id}`}>
                                    <ExternalLink className="size-3.5 mr-2" />
                                    Open Full Page
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleOpenEdit(lead)}>
                                  <Edit className="size-3.5 mr-2" />
                                  Edit Lead
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "QUALIFIED")}>
                                  Mark Qualified
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "PROPOSAL_SENT")}>
                                  Proposal Sent
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => {
                                    handleStatusChange(lead.id, "WON");
                                    setSelectedLead(lead);
                                    setIsConvertOpen(true);
                                  }}
                                  className="text-emerald-600"
                                >
                                  Close as Won
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "LOST")} className="text-rose-600">
                                  Mark Lost
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => setLeadToDelete({ id: lead.id, title: lead.title })}
                                  className="text-destructive focus:text-destructive"
                                >
                                  <Trash2 className="size-3.5 mr-2" />
                                  Delete Lead
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            <User className="size-3 text-muted-foreground shrink-0" />
                            <span className="truncate">{lead.name}</span>
                          </div>
                          {lead.company && (
                            <div className="flex items-center gap-1.5">
                              <Building className="size-3 text-muted-foreground shrink-0" />
                              <span className="truncate">{lead.company}</span>
                            </div>
                          )}
                        </div>

                        <div className="mt-2.5 pt-2 border-t border-border/60 flex items-center justify-between">
                          <span className="text-xs font-bold text-foreground tabular-nums">
                            {formatCurrency(lead.estimatedValue)}
                          </span>

                          <div className="flex items-center gap-1">
                            {lead.assignedTo?.name ? (
                              <Avatar className="size-5 text-[9px]">
                                <AvatarFallback className="bg-primary/10 text-primary font-medium">
                                  {lead.assignedTo.name.charAt(0)}
                                </AvatarFallback>
                              </Avatar>
                            ) : (
                              <span className="text-xs text-muted-foreground/80">Unassigned</span>
                            )}
                          </div>
                        </div>

                        {/* Quick action button */}
                        {lead.status === "WON" && !lead.convertedToClientId && (
                          <div className="mt-2 pt-1">
                            <Button
                              size="xs"
                              variant="default"
                              className="w-full text-xs h-6 gap-1"
                              onMouseDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedLead(lead);
                                setIsConvertOpen(true);
                              }}
                            >
                              <Sparkles className="size-3" />
                              Convert to Client
                            </Button>
                          </div>
                        )}
                        {lead.convertedToClientId && (
                          <div className="mt-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <CheckCircle2 className="size-3" />
                            Client Active
                          </div>
                        )}
                      </Card>
                    ))
                  )}

                  {columnLeads.length > 0 && dragOverColumn === col.id && (
                    <div className="h-10 rounded-lg border-2 border-dashed border-primary/50 bg-primary/5 flex items-center justify-center text-xs font-medium text-primary animate-pulse">
                      Drop here to move to {col.title}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Table View */
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Deal Title</TableHead>
                <TableHead>Contact / Company</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Assigned Rep</TableHead>
                <TableHead>Next Follow-Up</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLeads.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-12">
                    <EmptyState
                      icon={Target}
                      title="No leads found"
                      description="No leads match your criteria. Add your first sales lead to get started."
                    />
                  </TableCell>
                </TableRow>
              ) : (
                filteredLeads.map((lead) => {
                  const col = PIPELINE_COLUMNS.find((c) => c.id === lead.status);
                  return (
                    <TableRow
                      key={lead.id}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() => setSelectedLead(lead)}
                    >
                      <TableCell className="font-semibold text-xs text-foreground max-w-[200px]">
                        <span className="line-clamp-1">{lead.title}</span>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium text-foreground">{lead.name}</p>
                          <p className="text-xs text-muted-foreground">{lead.company || lead.email}</p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={col?.badgeVariant || "neutral"} dot className="text-xs">
                          {lead.status.replace(/_/g, " ")}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums font-semibold text-xs text-foreground">
                        {formatCurrency(lead.estimatedValue)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {lead.source}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {lead.assignedTo?.name || "Unassigned"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {lead.nextFollowUp ? new Date(lead.nextFollowUp).toLocaleDateString() : "—"}
                      </TableCell>
                      <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button aria-label="More actions for this lead" variant="ghost" size="icon-xs">
                              <MoreHorizontal className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 text-xs">
                            <DropdownMenuItem onClick={() => setSelectedLead(lead)}>
                              View Quick Details
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild>
                              <Link href={`/dashboard/leads/${lead.id}`}>
                                <ExternalLink className="size-3.5 mr-2" />
                                Open Full Page
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleOpenEdit(lead)}>
                              <Edit className="size-3.5 mr-2" />
                              Edit Lead
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "QUALIFIED")}>
                              Mark Qualified
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "PROPOSAL_SENT")}>
                              Proposal Sent
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => {
                                handleStatusChange(lead.id, "WON");
                                setSelectedLead(lead);
                                setIsConvertOpen(true);
                              }}
                              className="text-emerald-600"
                            >
                              Close as Won
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleStatusChange(lead.id, "LOST")} className="text-rose-600">
                              Mark Lost
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => setLeadToDelete({ id: lead.id, title: lead.title })}
                              className="text-destructive focus:text-destructive"
                            >
                              <Trash2 className="size-3.5 mr-2" />
                              Delete Lead
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>
      )}

      {viewMode === "table" && data?.total !== undefined && data.page && data.pageSize && data.totalPages && (
        <PaginationBar
          info={{ page: data.page, pageSize: data.pageSize, total: data.total, totalPages: data.totalPages }}
          isLoading={isLoading}
          label="leads"
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {/* Create Lead Dialog */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Plus className="size-5 text-primary" />
              Add New Sales Lead
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Capture a new prospective client inquiry or project deal.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateLead} className="space-y-3.5 mt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label htmlFor="lead-title" className="text-xs">Deal / Opportunity Title *</Label>
                <Input
                  id="lead-title"
                  placeholder="e.g. Nike Social Media Management Retainer"
                  value={newLead.title}
                  onChange={(e) => setNewLead({ ...newLead, title: e.target.value })}
                  required
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-contact" className="text-xs">Contact Person Name *</Label>
                <Input
                  id="lead-contact"
                  placeholder="e.g. John Doe"
                  value={newLead.name}
                  onChange={(e) => setNewLead({ ...newLead, name: e.target.value })}
                  required
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-company" className="text-xs">Brand / Company Name</Label>
                <Input
                  id="lead-company"
                  placeholder="e.g. Acme Industries"
                  value={newLead.company}
                  onChange={(e) => setNewLead({ ...newLead, company: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-email" className="text-xs">Email Address</Label>
                <Input
                  id="lead-email"
                  type="email"
                  placeholder="contact@brand.com"
                  value={newLead.email}
                  onChange={(e) => setNewLead({ ...newLead, email: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-phone" className="text-xs">Phone / WhatsApp</Label>
                <Input
                  id="lead-phone"
                  placeholder="+91 98765 43210"
                  value={newLead.phone}
                  onChange={(e) => setNewLead({ ...newLead, phone: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-val" className="text-xs">Estimated Value (INR)</Label>
                <Input
                  id="lead-val"
                  type="number"
                  placeholder="e.g. 75000"
                  value={newLead.estimatedValue}
                  onChange={(e) => setNewLead({ ...newLead, estimatedValue: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="lead-source" className="text-xs">Lead Source</Label>
                <Select
                  value={newLead.source}
                  onValueChange={(val) => setNewLead({ ...newLead, source: val })}
                >
                  <SelectTrigger id="lead-source" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INBOUND">Inbound Inquiry</SelectItem>
                    <SelectItem value="WEBSITE">Website Form</SelectItem>
                    <SelectItem value="INSTAGRAM">Instagram DM</SelectItem>
                    <SelectItem value="LINKEDIN">LinkedIn Outreach</SelectItem>
                    <SelectItem value="REFERRAL">Referral</SelectItem>
                    <SelectItem value="COLD_OUTREACH">Cold Outreach</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="lead-stage" className="text-xs">Initial Pipeline Stage</Label>
                <Select
                  value={newLead.status}
                  onValueChange={(val) => setNewLead({ ...newLead, status: val })}
                >
                  <SelectTrigger id="lead-stage" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NEW">New Inquiries</SelectItem>
                    <SelectItem value="CONTACTED">Contacted</SelectItem>
                    <SelectItem value="QUALIFIED">Qualified</SelectItem>
                    <SelectItem value="PROPOSAL_SENT">Proposal Sent</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="lead-rep" className="text-xs">Assigned Sales Rep</Label>
                <Select
                  value={newLead.assignedToId}
                  onValueChange={(val) => setNewLead({ ...newLead, assignedToId: val })}
                >
                  <SelectTrigger id="lead-rep" className="mt-1">
                    <SelectValue placeholder="Select team member" />
                  </SelectTrigger>
                  <SelectContent>
                    {usersData.map((u: any) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="lead-follow" className="text-xs">Next Follow-Up Date</Label>
                <Input
                  id="lead-follow"
                  type="date"
                  value={newLead.nextFollowUp}
                  onChange={(e) => setNewLead({ ...newLead, nextFollowUp: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="lead-notes" className="text-xs">Requirements & Notes</Label>
                <Textarea
                  id="lead-notes"
                  placeholder="Client requirements, deliverables, budget discussion, remarks..."
                  value={newLead.notes}
                  onChange={(e) => setNewLead({ ...newLead, notes: e.target.value })}
                  rows={3}
                  className="mt-1 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border/70">
              <Button type="button" variant="outline" size="sm" onClick={() => setIsCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={isSubmitting}>
                Create Lead
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Lead Details & Activity Drawer */}
      {selectedLead && (
        <Dialog open={!!selectedLead} onOpenChange={(open) => !open && setSelectedLead(null)}>
          <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <DialogTitle className="text-xl font-bold flex items-center gap-2">
                    <Target className="size-5 text-primary" />
                    {selectedLead.title}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                    Contact: {selectedLead.name} {selectedLead.company ? `(${selectedLead.company})` : ""}
                  </DialogDescription>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Select
                    value={selectedLead.status}
                    onValueChange={(val) => handleStatusChange(selectedLead.id, val as LeadStatus)}
                  >
                    <SelectTrigger aria-label="Lead stage" className="h-8 text-xs font-semibold">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="NEW">New Inquiry</SelectItem>
                      <SelectItem value="CONTACTED">Contacted</SelectItem>
                      <SelectItem value="QUALIFIED">Qualified</SelectItem>
                      <SelectItem value="PROPOSAL_SENT">Proposal Sent</SelectItem>
                      <SelectItem value="WON">Closed Won</SelectItem>
                      <SelectItem value="LOST">Closed Lost</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-4 pt-2">
              {/* Meta details banner */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-border p-3 bg-muted/20">
                <div>
                  <p className="text-xs uppercase font-semibold text-muted-foreground">Deal Value</p>
                  <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
                    {formatCurrency(selectedLead.estimatedValue)}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase font-semibold text-muted-foreground">Lead Source</p>
                  <p className="text-xs font-medium text-foreground mt-0.5">{selectedLead.source}</p>
                </div>
                <div>
                  <p className="text-xs uppercase font-semibold text-muted-foreground">Email</p>
                  <p className="text-xs font-medium text-foreground truncate mt-0.5">
                    {selectedLead.email || "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase font-semibold text-muted-foreground">Phone</p>
                  <p className="text-xs font-medium text-foreground truncate mt-0.5">
                    {selectedLead.phone || "—"}
                  </p>
                </div>
              </div>

              {/* Conversion bar if Won */}
              {selectedLead.status === "WON" && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-4 text-emerald-600 dark:text-emerald-400" />
                    <div>
                      <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                        {selectedLead.convertedToClientId ? "Client Created" : "Deal is Won!"}
                      </p>
                      <p className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                        {selectedLead.convertedToClientId
                          ? "This lead is active as an agency client in your CRM."
                          : "Ready to graduate this lead into your Client & Project workspace."}
                      </p>
                    </div>
                  </div>
                  {!selectedLead.convertedToClientId && (
                    <Button
                      size="sm"
                      onClick={() => setIsConvertOpen(true)}
                      className="gap-1.5"
                    >
                      <Sparkles className="size-3.5" />
                      Convert to Client
                    </Button>
                  )}
                </div>
              )}

              {/* Notes / Requirements */}
              {selectedLead.notes && (
                <div className="rounded-lg border border-border p-3 bg-card">
                  <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                    Requirements & Notes
                  </h4>
                  <p className="text-xs text-foreground whitespace-pre-wrap">{selectedLead.notes}</p>
                </div>
              )}

              {/* Activity Logger Form */}
              <form onSubmit={handleAddActivityNote} className="space-y-2">
                <Label htmlFor="act-note" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <MessageSquare className="size-3.5 text-primary" />
                  Log Call / Meeting / Note
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="act-note"
                    placeholder="e.g. Spoke on phone, sent quotation draft, follow up next Monday..."
                    value={activityNote}
                    onChange={(e) => setActivityNote(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <Button type="submit" size="sm" className="h-8 text-xs shrink-0" disabled={!activityNote.trim()}>
                    Log Note
                  </Button>
                </div>
              </form>

              {/* Activity Timeline */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Activity Timeline
                </h4>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {selectedLead.activities?.length ? (
                    selectedLead.activities.map((act) => (
                      <div key={act.id} className="flex items-start gap-2 text-xs p-2.5 rounded-lg border border-border/60 bg-muted/20">
                        <Clock className="size-3.5 text-primary shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <p className="text-foreground text-xs">{act.content}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {new Date(act.createdAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No activities recorded yet.</p>
                  )}
                </div>
              </div>

              {/* Footer action */}
              <div className="flex justify-between items-center pt-2 border-t border-border/70">
                <div className="flex items-center gap-2">
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                  >
                    <Link href={`/dashboard/leads/${selectedLead.id}`}>
                      <ExternalLink className="size-3.5" />
                      Full Page
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleOpenEdit(selectedLead)}
                    className="gap-1.5"
                  >
                    <Edit className="size-3.5" />
                    Edit Lead
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setLeadToDelete({ id: selectedLead.id, title: selectedLead.title })}
                    className="gap-1.5"
                  >
                    <Trash2 className="size-3.5" />
                    Delete Lead
                  </Button>
                </div>
                <Button variant="outline" size="sm" onClick={() => setSelectedLead(null)}>
                  Close
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Edit Lead Dialog */}
      <Dialog open={!!editingLead} onOpenChange={(open) => !open && setEditingLead(null)}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Edit className="size-5 text-primary" />
              Edit Sales Lead
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Update inquiry details, valuation, follow-up timeline, and requirements.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleUpdateLead} className="space-y-3.5 mt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label htmlFor="edit-lead-title" className="text-xs">Deal / Opportunity Title *</Label>
                <Input
                  id="edit-lead-title"
                  placeholder="e.g. Nike Social Media Management Retainer"
                  value={editFormData.title}
                  onChange={(e) => setEditFormData({ ...editFormData, title: e.target.value })}
                  required
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-contact" className="text-xs">Contact Person Name *</Label>
                <Input
                  id="edit-lead-contact"
                  placeholder="e.g. John Doe"
                  value={editFormData.name}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  required
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-company" className="text-xs">Brand / Company Name</Label>
                <Input
                  id="edit-lead-company"
                  placeholder="e.g. Acme Industries"
                  value={editFormData.company}
                  onChange={(e) => setEditFormData({ ...editFormData, company: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-email" className="text-xs">Email Address</Label>
                <Input
                  id="edit-lead-email"
                  type="email"
                  placeholder="contact@brand.com"
                  value={editFormData.email}
                  onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-phone" className="text-xs">Phone / WhatsApp</Label>
                <Input
                  id="edit-lead-phone"
                  placeholder="+91 98765 43210"
                  value={editFormData.phone}
                  onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-val" className="text-xs">Estimated Value (INR)</Label>
                <Input
                  id="edit-lead-val"
                  type="number"
                  placeholder="e.g. 75000"
                  value={editFormData.estimatedValue}
                  onChange={(e) => setEditFormData({ ...editFormData, estimatedValue: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="edit-lead-source" className="text-xs">Lead Source</Label>
                <Select
                  value={editFormData.source}
                  onValueChange={(val) => setEditFormData({ ...editFormData, source: val })}
                >
                  <SelectTrigger id="edit-lead-source" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INBOUND">Inbound Inquiry</SelectItem>
                    <SelectItem value="WEBSITE">Website Form</SelectItem>
                    <SelectItem value="INSTAGRAM">Instagram DM</SelectItem>
                    <SelectItem value="LINKEDIN">LinkedIn Outreach</SelectItem>
                    <SelectItem value="REFERRAL">Referral</SelectItem>
                    <SelectItem value="COLD_OUTREACH">Cold Outreach</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="edit-lead-stage" className="text-xs">Pipeline Stage</Label>
                <Select
                  value={editFormData.status}
                  onValueChange={(val) => setEditFormData({ ...editFormData, status: val as LeadStatus })}
                >
                  <SelectTrigger id="edit-lead-stage" className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NEW">New Inquiries</SelectItem>
                    <SelectItem value="CONTACTED">Contacted</SelectItem>
                    <SelectItem value="QUALIFIED">Qualified</SelectItem>
                    <SelectItem value="PROPOSAL_SENT">Proposal Sent</SelectItem>
                    <SelectItem value="WON">Closed Won</SelectItem>
                    <SelectItem value="LOST">Closed Lost</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="edit-lead-rep" className="text-xs">Assigned Sales Rep</Label>
                <Select
                  value={editFormData.assignedToId || "NONE"}
                  onValueChange={(val) => setEditFormData({ ...editFormData, assignedToId: val === "NONE" ? "" : val })}
                >
                  <SelectTrigger id="edit-lead-rep" className="mt-1">
                    <SelectValue placeholder="Select team member" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Unassigned</SelectItem>
                    {usersData.map((u: any) => (
                      <SelectItem key={u.id} value={String(u.id)}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="edit-lead-follow" className="text-xs">Next Follow-Up Date</Label>
                <Input
                  id="edit-lead-follow"
                  type="date"
                  value={editFormData.nextFollowUp}
                  onChange={(e) => setEditFormData({ ...editFormData, nextFollowUp: e.target.value })}
                  className="mt-1"
                />
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="edit-lead-notes" className="text-xs">Requirements & Notes</Label>
                <Textarea
                  id="edit-lead-notes"
                  placeholder="Client requirements, deliverables, budget discussion, remarks..."
                  value={editFormData.notes}
                  onChange={(e) => setEditFormData({ ...editFormData, notes: e.target.value })}
                  rows={3}
                  className="mt-1 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border/70">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingLead(null)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" loading={isUpdatingLead}>
                Save Changes
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Convert Lead to Client Modal */}
      <Dialog open={isConvertOpen} onOpenChange={setIsConvertOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Sparkles className="size-5 text-emerald-500" />
              Convert Lead to Active Client
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              This will create a new Client record from this lead and transition it into active agency delivery.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2">
            <div className="rounded-lg border border-border p-3 bg-muted/20 space-y-1 text-xs">
              <p><strong>Client Name:</strong> {selectedLead?.name}</p>
              <p><strong>Company:</strong> {selectedLead?.company || selectedLead?.title}</p>
              <p><strong>Email:</strong> {selectedLead?.email || "Will be generated"}</p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="create-proj"
                checked={createProjectOnConvert}
                onChange={(e) => setCreateProjectOnConvert(e.target.checked)}
                className="size-4 rounded border-border"
              />
              <Label htmlFor="create-proj" className="text-xs cursor-pointer">
                Automatically initialize project workspace for this client
              </Label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border/70">
            <Button variant="outline" size="sm" onClick={() => setIsConvertOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              loading={isSubmitting}
              onClick={handleConvertLead}
              className="gap-1.5"
            >
              <CheckCircle2 className="size-3.5" />
              Confirm Conversion
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <DeleteConfirmationDialog
        isOpen={!!leadToDelete}
        onClose={() => setLeadToDelete(null)}
        onConfirm={confirmDeleteLead}
        itemName={leadToDelete?.title || "Lead"}
        entityType="lead"
        isLoading={isDeletingLead}
      />
    </div>
  );
}
