"use client";

import { useId, useState } from "react";
import { Lock, Unlock, AlertTriangle, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

interface FieldLockIndicatorProps {
    fieldPath: string;
    caseNumber?: string;
    isLocked: boolean;
    lockedAt?: string;
    unlockReason?: string;
    canUnlock?: boolean;
    onUnlock?: (reason: string) => void;
}

function formatFieldName(fieldPath: string) {
    const words = fieldPath.replace(/_/g, " ").trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatFullDate(value: string) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/**
 * FieldLockIndicator — displays a lock badge on court-order-locked fields.
 *
 * Per spec:
 * - Locked fields display: "Locked by case [case-number]"
 * - Tooltip: "This field is set by court order. Contact your attorney to request changes."
 * - Professionals can unlock specific fields (requires confirmation + reason)
 */
export function FieldLockIndicator({
    fieldPath,
    caseNumber,
    isLocked,
    lockedAt,
    unlockReason,
    canUnlock = false,
    onUnlock,
}: FieldLockIndicatorProps) {
    const [showUnlockDialog, setShowUnlockDialog] = useState(false);
    const [reason, setReason] = useState("");
    const [confirming, setConfirming] = useState(false);
    const uid = useId();
    const tooltipId = `${uid}-lock-tooltip`;
    const reasonId = `${uid}-unlock-reason`;

    const caseLabel = caseNumber || "number not recorded";

    const handleUnlock = () => {
        if (!reason.trim()) return;
        setConfirming(true);
        onUnlock?.(reason);
        setTimeout(() => {
            setShowUnlockDialog(false);
            setReason("");
            setConfirming(false);
        }, 300);
    };

    if (!isLocked) {
        // Show unlock history if previously unlocked
        if (unlockReason) {
            return (
                <div className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Unlock className="h-3 w-3" aria-hidden="true" />
                    <span>Unlocked: {unlockReason}</span>
                </div>
            );
        }
        return null;
    }

    return (
        <div className="relative inline-block">
            {/* Lock Badge */}
            <div className="group relative inline-flex items-center">
                <Badge
                    tabIndex={0}
                    aria-describedby={tooltipId}
                    className="bg-cg-amber-subtle text-cg-amber-dark border border-cg-amber-tint hover:bg-cg-amber-subtle
                     transition-colors cursor-default text-xs font-medium gap-1.5 py-1 px-2.5
                     focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
                >
                    <Lock className="h-3 w-3 text-cg-amber-dark" aria-hidden="true" />
                    <span>Locked by case {caseLabel}</span>
                </Badge>

                {/* Tooltip (shown on hover and keyboard focus) */}
                <div
                    id={tooltipId}
                    role="tooltip"
                    className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-72
                      bg-cg-ink text-white text-sm rounded-lg p-3 shadow-[var(--portal-shadow-md)]
                      opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-events-none
                      transition-opacity duration-200 z-50 surface-dark"
                >
                    <div className="flex items-start gap-2">
                        <Info className="h-3.5 w-3.5 text-cg-amber-bright mt-0.5 flex-shrink-0" aria-hidden="true" />
                        <div>
                            <p className="font-medium mb-1">Set by court order</p>
                            <p className="text-white/85 leading-relaxed">
                                This field is set by court order. Contact your attorney to request changes.
                            </p>
                            {lockedAt && (
                                <p className="text-white/75 mt-1.5 text-xs">
                                    Locked on {formatFullDate(lockedAt)}
                                </p>
                            )}
                        </div>
                    </div>
                    <div className="absolute left-1/2 -translate-x-1/2 top-full w-2 h-2 bg-cg-ink rotate-45 -mt-1" aria-hidden="true" />
                </div>
            </div>

            {/* Professional Unlock Button */}
            {canUnlock && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="ml-2 h-11 text-sm text-muted-foreground hover:text-cg-amber-dark hover:bg-cg-amber-subtle px-2"
                    onClick={() => setShowUnlockDialog(true)}
                    aria-label={`Unlock ${formatFieldName(fieldPath)}`}
                >
                    <Unlock className="h-3 w-3 mr-1" aria-hidden="true" />
                    Unlock
                </Button>
            )}

            {/* Unlock Dialog */}
            <Dialog
                open={showUnlockDialog}
                onOpenChange={(open) => {
                    if (!open) setShowUnlockDialog(false);
                }}
            >
                <DialogContent className="max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <AlertTriangle className="h-5 w-5 text-cg-amber" aria-hidden="true" />
                            Unlock court-ordered field
                        </DialogTitle>
                        <DialogDescription>
                            The unlock and your reason are recorded in the case timeline.
                        </DialogDescription>
                    </DialogHeader>

                    <dl className="bg-cg-amber-subtle border border-cg-amber-tint rounded-lg p-3 text-sm text-cg-amber-dark">
                        <div className="flex gap-1">
                            <dt className="font-semibold">Field:</dt>
                            <dd>{formatFieldName(fieldPath)}</dd>
                        </div>
                        <div className="flex gap-1 mt-1">
                            <dt className="font-semibold">Locked by:</dt>
                            <dd>Case {caseLabel}</dd>
                        </div>
                    </dl>

                    <div>
                        <label htmlFor={reasonId} className="text-sm font-medium text-foreground block mb-1.5">
                            Reason for unlocking (required)
                        </label>
                        <Input
                            id={reasonId}
                            required
                            placeholder="For example: a new court order supersedes the previous one"
                            value={reason}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReason(e.target.value)}
                            className="w-full"
                        />
                    </div>

                    <DialogFooter>
                        <Button variant="outline" onClick={() => setShowUnlockDialog(false)}>
                            Cancel
                        </Button>
                        <Button
                            variant="warning"
                            onClick={handleUnlock}
                            disabled={!reason.trim() || confirming}
                        >
                            <Unlock className="h-4 w-4 mr-2" aria-hidden="true" />
                            Unlock this field
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}

// ---- FieldLockSummary: shows lock status for an agreement ----
interface FieldLockSummaryProps {
    locks: Array<{
        id: string;
        field_path: string;
        case_number: string;
        display: string;
        is_locked: boolean;
        locked_at: string | null;
        agreement_id: string;
        unlocked_at: string | null;
        unlock_reason: string | null;
    }>;
    onUnlock?: (lockId: string, reason: string) => void;
    canUnlock?: boolean;
}

export function FieldLockSummary({ locks, onUnlock, canUnlock = false }: FieldLockSummaryProps) {
    const activeLocks = locks.filter((l) => l.is_locked);
    const unlockedLocks = locks.filter((l) => !l.is_locked);

    if (locks.length === 0) return null;

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Lock className="h-4 w-4 text-cg-amber-dark" aria-hidden="true" />
                    Fields locked by court order
                </h4>
                <Badge variant="outline" className="text-xs">
                    {activeLocks.length} locked of {locks.length}
                </Badge>
            </div>

            <ul className="space-y-2">
                {activeLocks.map((lock) => (
                    <li
                        key={lock.id}
                        className="flex items-center justify-between px-3 py-2 bg-cg-amber-subtle border border-cg-amber-subtle rounded-lg"
                    >
                        <div className="flex items-center gap-2">
                            <Lock className="h-3.5 w-3.5 text-cg-amber-dark" aria-hidden="true" />
                            <span className="text-sm font-medium text-foreground">
                                {formatFieldName(lock.field_path)}
                            </span>
                            <span className="text-sm text-cg-amber-dark">Case {lock.case_number}</span>
                        </div>
                        {canUnlock && onUnlock && (
                            <FieldLockIndicator
                                fieldPath={lock.field_path}
                                caseNumber={lock.case_number}
                                isLocked={true}
                                lockedAt={lock.locked_at || undefined}
                                canUnlock
                                onUnlock={(reason) => onUnlock(lock.id, reason)}
                            />
                        )}
                    </li>
                ))}
            </ul>

            {unlockedLocks.length > 0 && (
                <details className="text-sm">
                    <summary className="text-sm text-muted-foreground cursor-pointer hover:text-foreground">
                        {unlockedLocks.length} previously unlocked field{unlockedLocks.length !== 1 ? "s" : ""}
                    </summary>
                    <ul className="mt-2 space-y-1 pl-2 border-l-2 border-border">
                        {unlockedLocks.map((lock) => (
                            <li key={lock.id} className="text-sm text-muted-foreground flex items-center gap-2">
                                <Unlock className="h-3 w-3" aria-hidden="true" />
                                <span>{formatFieldName(lock.field_path)}</span>
                                {lock.unlock_reason && <span>— {lock.unlock_reason}</span>}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
}
