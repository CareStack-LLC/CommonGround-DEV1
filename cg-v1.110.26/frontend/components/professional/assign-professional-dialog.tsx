"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface FirmMember {
    id: string;
    user_id: string;
    display_name: string;
    role: string;
    specializations: string[];
}

export function AssignProfessionalDialog({
    token,
    firmId,
    invitationId,
    onAccept,
    isAccepting,
    onCancel,
}: {
    token: string | null;
    firmId: string;
    invitationId: string;
    onAccept: (professionalId: string) => void;
    isAccepting: boolean;
    onCancel: () => void;
}) {
    const [members, setMembers] = useState<FirmMember[]>([]);
    const [loadedKey, setLoadedKey] = useState<string | null>(null);
    const [currentProfessionalId, setCurrentProfessionalId] = useState<string>("");
    const [selectedProfessional, setSelectedProfessional] = useState<string>("self");

    const requestKey = `${token ?? ""}|${firmId}`;
    const loading = loadedKey !== requestKey;

    useEffect(() => {
        if (!token) return;
        let cancelled = false;
        const headers = { Authorization: `Bearer ${token}` };

        fetch(`${API_BASE}/api/v1/professional/profile`, { headers })
            .then(async (response) => {
                if (!response.ok) return;
                const data: { id?: string } = await response.json();
                if (!cancelled) setCurrentProfessionalId(data.id || "");
            })
            .catch((error) => console.error("Error fetching professional profile:", error));

        fetch(`${API_BASE}/api/v1/professional/firms/${firmId}/members`, { headers })
            .then(async (response) => {
                if (!response.ok) return;
                const data: FirmMember[] | null = await response.json();
                if (!cancelled) setMembers(data || []);
            })
            .catch((error) => console.error("Error fetching firm members:", error))
            .finally(() => {
                if (!cancelled) setLoadedKey(`${token}|${firmId}`);
            });

        return () => {
            cancelled = true;
        };
    }, [token, firmId]);

    const handleSubmit = () => {
        if (selectedProfessional === "self") {
            onAccept(currentProfessionalId);
        } else {
            onAccept(selectedProfessional);
        }
    };

    return (
        <>
            <DialogHeader>
                <DialogTitle>Accept and assign case</DialogTitle>
                <DialogDescription>
                    Accept this case invitation and assign it to a professional in your firm.
                </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
                <div className="space-y-2">
                    <Label htmlFor="assign-professional" id="assign-professional-label">Assign to</Label>
                    {loading ? (
                        <div role="status" className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                            <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-cg-sage" aria-hidden="true" />
                            Loading firm members…
                        </div>
                    ) : (
                        <Select value={selectedProfessional} onValueChange={setSelectedProfessional}>
                            <SelectTrigger id="assign-professional" aria-labelledby="assign-professional-label">
                                <SelectValue placeholder="Choose a professional" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="self">Assign to myself</SelectItem>
                                {members.map((member) => (
                                    <SelectItem key={member.id} value={member.id}>
                                        {member.display_name} ({member.role})
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                </div>

                <div className="bg-muted/50 rounded-lg p-3 text-sm">
                    <p className="font-medium text-foreground mb-1">What happens next</p>
                    <ul className="text-muted-foreground space-y-1 list-disc list-inside">
                        <li>The selected professional will be assigned to this case</li>
                        <li>They will have access based on the requested scopes</li>
                        <li>The family will be notified of the acceptance</li>
                    </ul>
                </div>
            </div>

            <DialogFooter>
                <Button type="button" variant="outline" onClick={onCancel}>
                    Cancel
                </Button>
                <Button
                    onClick={handleSubmit}
                    disabled={isAccepting || loading || (selectedProfessional === "self" && !currentProfessionalId)}
                >
                    {isAccepting ? "Accepting invitation…" : "Accept and assign"}
                </Button>
            </DialogFooter>
        </>
    );
}
