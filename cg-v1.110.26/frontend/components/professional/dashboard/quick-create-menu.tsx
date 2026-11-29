"use client";

import Link from "next/link";
import {
    Plus,
    FolderOpen,
    Bot,
    Upload,
    Calendar,
    CheckSquare,
    ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const QUICK_CREATE_ITEMS = [
    {
        href: "/professional/cases/new",
        label: "New case",
        description: "Open a new client case",
        icon: <FolderOpen className="h-4 w-4 text-[var(--portal-primary)]" aria-hidden="true" />,
    },
    {
        href: "/professional/intake/new",
        label: "Send ARIA intake",
        description: "Email an intake link to a client",
        icon: <Bot className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    },
    {
        href: "/professional/documents/ocr",
        label: "Upload court order",
        description: "Read and lock the fields of a court order",
        icon: <Upload className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    },
    {
        href: "/professional/calendar?new=1",
        label: "Schedule court event",
        description: "Add a hearing, deadline or meeting",
        icon: <Calendar className="h-4 w-4 text-cg-slate" aria-hidden="true" />,
    },
];

interface QuickCreateMenuProps {
    onCreateTask?: () => void;
}

export function QuickCreateMenu({ onCreateTask }: QuickCreateMenuProps) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button className="gap-2 group">
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Create new
                    <ChevronDown
                        className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-180"
                        aria-hidden="true"
                    />
                </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-64 p-2">
                {QUICK_CREATE_ITEMS.map((item) => (
                    <DropdownMenuItem key={item.href} asChild>
                        <Link href={item.href} className="flex items-start gap-3 p-3 rounded-lg">
                            <span className="shrink-0 mt-0.5">{item.icon}</span>
                            <span>
                                <span className="block text-sm font-semibold text-foreground">{item.label}</span>
                                <span className="block text-sm text-muted-foreground mt-0.5">
                                    {item.description}
                                </span>
                            </span>
                        </Link>
                    </DropdownMenuItem>
                ))}

                {onCreateTask && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            onSelect={() => onCreateTask()}
                            className="flex items-start gap-3 p-3 rounded-lg"
                        >
                            <CheckSquare className="h-4 w-4 text-cg-sage-dark shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                                <span className="block text-sm font-semibold text-foreground">Create task</span>
                                <span className="block text-sm text-muted-foreground mt-0.5">
                                    Add a personal to-do item
                                </span>
                            </span>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
