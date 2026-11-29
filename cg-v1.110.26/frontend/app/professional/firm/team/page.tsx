"use client";

import { useState, useEffect, useCallback } from "react";
import { useProfessionalAuth } from "../../layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Users, UserPlus, MoreVertical, Shield, Clock, ArrowLeft, RefreshCw, Trash2, Loader2,
} from "lucide-react";
import Link from "next/link";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const FIRM_ROLES = [
  { value: "owner", label: "Owner", description: "Full access, can manage firm settings" },
  { value: "admin", label: "Admin", description: "Manage members, view all cases" },
  { value: "attorney", label: "Attorney", description: "Handle cases, control ARIA" },
  { value: "paralegal", label: "Paralegal", description: "Assist with cases, limited access" },
  { value: "intake", label: "Intake coordinator", description: "Manage intake sessions" },
  { value: "readonly", label: "Read only", description: "View cases only" },
];

const ROLE_COLORS: Record<string, string> = {
  owner: "bg-cg-sage-subtle text-foreground border-0",
  admin: "bg-cg-slate-subtle text-cg-slate-dark border-0",
  attorney: "bg-cg-sage-subtle text-cg-sage-dark border-0",
  paralegal: "bg-cg-slate-tint text-cg-slate-dark border-0",
  intake: "bg-cg-amber-subtle text-cg-amber-deep border-0",
  readonly: "bg-muted text-muted-foreground border-0",
};

const STATUS_COLORS: Record<string, string> = {
  active: "bg-cg-sage-subtle text-cg-sage-dark border-0",
  invited: "bg-cg-slate-subtle text-cg-slate-dark border-0",
  suspended: "bg-cg-error-subtle text-cg-error-dark border-0",
  removed: "bg-muted text-muted-foreground border-0",
};

interface Member {
  id: string;
  professional_id: string | null;
  firm_id: string;
  role: string;
  status: string;
  invited_at: string | null;
  joined_at: string | null;
  invited_by: string | null;
  invite_email: string | null;
  professional_name: string | null;
  professional_email: string | null;
  professional_type: string | null;
}

export default function TeamManagementPage() {
  const { token, activeFirm } = useProfessionalAuth();
  const { toast } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isInviting, setIsInviting] = useState(false);
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  const [inviteData, setInviteData] = useState({ email: "", role: "attorney" });
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null);

  const fetchMembers = useCallback(async () => {
    if (!activeFirm) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) setMembers(await res.json());
    } catch (err) {
      console.error("Error fetching members:", err);
    } finally {
      setIsLoading(false);
    }
  }, [activeFirm, token]);

  useEffect(() => {
    if (!token || !activeFirm) return;
    const run = async () => {
      await fetchMembers();
    };
    run();
  }, [token, activeFirm, fetchMembers]);

  const handleInvite = async () => {
    if (!activeFirm || !inviteData.email) return;
    setIsInviting(true);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members/invite`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(inviteData),
      });
      if (res.ok) {
        toast({ title: "Invitation sent", description: `Sent to ${inviteData.email}.` });
        setShowInviteDialog(false);
        setInviteData({ email: "", role: "attorney" });
        fetchMembers();
      } else {
        const error = await res.json().catch(() => ({}));
        throw new Error(
          typeof error.detail === "string"
            ? error.detail
            : "We couldn't send the invitation. Check the email address and try again."
        );
      }
    } catch (err: unknown) {
      toast({
        title: "Invitation not sent",
        description:
          err instanceof Error
            ? err.message
            : "We couldn't send the invitation. Check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsInviting(false);
    }
  };

  const handleUpdateRole = async (memberId: string, newRole: string) => {
    if (!activeFirm) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members/${memberId}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ role: newRole }),
      });
      if (!res.ok) throw new Error("Failed to update role");
      toast({ title: "Role updated" });
      fetchMembers();
    } catch {
      toast({ title: "Role not changed", description: "We couldn't update this member's role. Try again.", variant: "destructive" });
    }
  };

  const handleResendInvite = async (memberId: string) => {
    if (!activeFirm) return;
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members/${memberId}/resend`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to resend");
      toast({ title: "Invitation resent" });
    } catch {
      toast({ title: "Invitation not resent", description: "We couldn't resend the invitation. Try again.", variant: "destructive" });
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!activeFirm) return;
    setMemberToRemove(null);
    try {
      const res = await fetch(`${API_BASE}/api/v1/professional/firms/${activeFirm.id}/members/${memberId}`, {
        method: "DELETE", headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to remove member");
      toast({ title: "Member removed" });
      fetchMembers();
    } catch {
      toast({ title: "Member not removed", description: "We couldn't remove this member. Try again.", variant: "destructive" });
    }
  };

  const getInitials = (name?: string | null, email?: string | null) => {
    if (name) {
      const parts = name.split(" ");
      return parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : name[0].toUpperCase();
    }
    return email ? email[0].toUpperCase() : "?";
  };

  const isOwner = (member: Member) => member.role === "owner";
  const hasActions = (member: Member) => !isOwner(member);
  const memberLabel = (member: Member | null) =>
    member?.professional_name || member?.professional_email || member?.invite_email || "this member";

  if (!activeFirm) {
    return (
      <div className="max-w-4xl mx-auto py-12 text-center">
        <Users className="h-10 w-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
        <h2 className="text-base font-semibold text-foreground">No firm selected</h2>
        <p className="text-sm text-muted-foreground mt-1">Choose a firm from the header to manage its team members.</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Link href="/professional/firm" className="inline-flex items-center gap-1.5 text-sm text-cg-sage hover:text-cg-sage-dark font-medium mb-2 min-h-11">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Firm settings
          </Link>
          <h1 className="text-2xl font-bold text-foreground tracking-tight">Team members</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage who has access to your firm&apos;s cases and data.</p>
        </div>
        <Dialog open={showInviteDialog} onOpenChange={setShowInviteDialog}>
          <DialogTrigger asChild>
            <Button className="gap-2">
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Invite member
            </Button>
          </DialogTrigger>
          <DialogContent className="rounded-2xl">
            <DialogHeader>
              <DialogTitle>Invite a team member</DialogTitle>
              <DialogDescription>They&apos;ll receive an email with instructions to join your firm.</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <Label htmlFor="invite-email" className="text-sm text-foreground">Email address</Label>
                <Input id="invite-email" autoComplete="email" type="email" placeholder="colleague@example.com" value={inviteData.email}
                  onChange={(e) => setInviteData({ ...inviteData, email: e.target.value })}
                  className="border-border focus:border-cg-sage" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="invite-role" className="text-sm text-foreground">Role</Label>
                <Select value={inviteData.role} onValueChange={(v) => setInviteData({ ...inviteData, role: v })}>
                  <SelectTrigger id="invite-role" className="border-border"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FIRM_ROLES.filter((r) => r.value !== "owner").map((role) => (
                      <SelectItem key={role.value} value={role.value}>
                        <div><span className="font-medium">{role.label}</span><span className="text-xs text-muted-foreground ml-2">{role.description}</span></div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setShowInviteDialog(false)}>Cancel</Button>
              <Button onClick={handleInvite} disabled={isInviting || !inviteData.email}>
                {isInviting ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Sending invitation…</> : "Send invitation"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Members List */}
      {isLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status" aria-live="polite">
          <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
          Loading team members…
        </div>
      ) : members.length === 0 ? (
        <Card className="rounded-2xl border border-border">
          <CardContent className="py-12 text-center">
            <Users className="h-10 w-10 mx-auto text-muted-foreground mb-3" aria-hidden="true" />
            <h2 className="text-base font-semibold text-foreground">No team members yet</h2>
            <p className="text-sm text-muted-foreground mt-1 mb-4">Colleagues you invite will appear here with their role and status.</p>
            <Button onClick={() => setShowInviteDialog(true)} className="gap-2">
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Invite a team member
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="rounded-2xl border border-border overflow-hidden">
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {members.map((member) => (
                <li key={member.id} className="flex items-center justify-between p-4 hover:bg-muted/50 transition-colors">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-cg-sage-subtle flex items-center justify-center text-sm font-bold text-foreground" aria-hidden="true">
                      {getInitials(member.professional_name, member.professional_email || member.invite_email)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          {member.professional_name || member.invite_email || "Pending invitation"}
                        </p>
                        {member.status === "invited" && (
                          <Badge variant="outline" className="text-xs border-cg-slate/30 text-cg-slate-dark gap-1">
                            <Clock className="h-3 w-3" aria-hidden="true" /> Pending
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground">{member.professional_email || member.invite_email}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge className={`text-xs ${ROLE_COLORS[member.role] || "bg-muted"}`}>
                      {FIRM_ROLES.find((r) => r.value === member.role)?.label || member.role}
                    </Badge>
                    <Badge className={`text-xs capitalize ${STATUS_COLORS[member.status] || "bg-muted"}`}>
                      {member.status}
                    </Badge>

                    {/* Only show menu for non-owners */}
                    {hasActions(member) ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            aria-label={`Actions for ${memberLabel(member)}`}
                            variant="ghost"
                            size="icon"
                            className="rounded-lg"
                          >
                            <MoreVertical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="rounded-xl">
                          <DropdownMenuItem disabled className="text-sm text-muted-foreground">
                            <Shield className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Change role
                          </DropdownMenuItem>
                          {FIRM_ROLES.filter((r) => r.value !== "owner" && r.value !== member.role).map((role) => (
                            <DropdownMenuItem key={role.value} onClick={() => handleUpdateRole(member.id, role.value)} className="pl-8 text-sm">
                              {role.label}
                            </DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          {member.status === "invited" && (
                            <DropdownMenuItem onClick={() => handleResendInvite(member.id)} className="text-sm">
                              <RefreshCw className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Resend invitation
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => setMemberToRemove(member)} className="text-cg-error text-sm">
                            <Trash2 className="h-3.5 w-3.5 mr-2" aria-hidden="true" /> Remove member
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <div className="w-11" aria-hidden="true" /> /* Spacer for owner alignment */
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {/* Role Legend */}
      <Card className="rounded-2xl border border-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium text-foreground">Role permissions</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FIRM_ROLES.map((role) => (
              <div key={role.value} className="flex items-center gap-2.5">
                <Badge className={`text-xs ${ROLE_COLORS[role.value]}`}>{role.label}</Badge>
                <p className="text-sm text-muted-foreground">{role.description}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Remove member confirmation (replaces window.confirm) */}
      <Dialog open={memberToRemove !== null} onOpenChange={(open) => { if (!open) setMemberToRemove(null); }}>
        <DialogContent className="rounded-2xl">
          <DialogHeader>
            <DialogTitle>Remove {memberLabel(memberToRemove)}?</DialogTitle>
            <DialogDescription>
              They will lose access to your firm&apos;s cases and data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMemberToRemove(null)}>Keep member</Button>
            <Button variant="destructive" onClick={() => memberToRemove && handleRemoveMember(memberToRemove.id)}>
              Remove member
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
