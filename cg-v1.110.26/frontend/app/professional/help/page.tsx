"use client";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
    Search, BookOpen, LayoutGrid, MessageCircleQuestion,
    PlayCircle, ChevronRight, Clock, ArrowLeft, ExternalLink,
    Compass, HelpCircle, CheckCircle2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { useProfessionalAuth } from "../layout";
import { sanitizeHtml } from "@/lib/sanitize";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────
interface HelpArticle {
    id: string;
    category: "getting-started" | "features" | "faqs";
    title: string;
    excerpt?: string;
    content: string;
    video_url?: string;
    read_time_minutes: number;
    sort_order: number;
}

interface CompletedTour {
    tour_id?: string;
}

interface Tour {
    id: string;
    label: string;
    description: string;
    steps: number;
    page: string;
}

// ─────────────────────────────────────────────
// Fallback static articles (shown while DB loads)
// ─────────────────────────────────────────────
const STATIC_ARTICLES: HelpArticle[] = [
    {
        id: "s1", category: "getting-started", title: "Welcome to the Professional portal",
        excerpt: "The main parts of the Professional portal, in 3 minutes.",
        content: "# Welcome to the Professional portal\n\nThe Professional portal gives attorneys, mediators and parenting coordinators one view of all their family law cases.\n\n## Main features\n\n- **Dashboard** — Case alerts and upcoming events\n- **Case management** — Filter, tag and bulk-manage assigned cases\n- **ARIA intake** — Send intake sessions to clients, conducted by ARIA\n- **Compliance reports** — Generate clear, printable PDF or Excel reports with a SHA-256 hash",
        read_time_minutes: 3, sort_order: 1,
    },
    {
        id: "s2", category: "getting-started", title: "Setting up your professional profile",
        excerpt: "Add your credentials, practice areas and biography for the directory.",
        content: "# Setting up your professional profile\n\n## Required fields\n\n- **Full name** — As it appears on your bar card\n- **License number and state** — Required for verification\n- **Professional type** — Attorney, mediator or parenting coordinator\n\n## Recommended\n\n- **Headline**, **Biography**, **Practice areas**, **Languages**",
        read_time_minutes: 3, sort_order: 2,
    },
    {
        id: "s3", category: "features", title: "How to send an ARIA intake session",
        excerpt: "Send clients an intake conversation with ARIA. ARIA records the answers as structured data.",
        content: "# How to send an ARIA intake session\n\n## Steps\n\n1. Go to **Intake center**\n2. Select **Create ARIA intake**\n3. Enter the client's name, email and phone\n4. Choose an intake template\n5. Select **Send** — the client receives a secure link by email\n\n## After the client completes the intake\n\n- The status changes to **Completed**\n- Review the **Summary**, **Extracted data** and **Transcript**\n- Select **Convert to case** to create a case file",
        read_time_minutes: 5, sort_order: 4,
    },
    {
        id: "s4", category: "features", title: "Generating compliance reports",
        excerpt: "Create clear, printable PDF and Excel compliance reports with a SHA-256 hash.",
        content: "# Generating compliance reports\n\n## Steps\n\n1. Open a case and go to the **Compliance** tab\n2. Select **Generate report**\n3. Choose the report type, date range and export format (PDF or Excel)\n4. Add a signature line if you need one\n5. Select **Generate**\n\n## Checking a report\n\nEach report shows the **SHA-256 hash** of its contents. If a copy has been changed, its hash will not match.",
        read_time_minutes: 4, sort_order: 5,
    },
    {
        id: "s5", category: "features", title: "Court-order import",
        excerpt: "Upload a court order PDF. ARIA reads the fields, and you approve and lock them.",
        content: "# Court-order import\n\n1. Go to **Documents** and select **Scan a court order**\n2. Choose a supported California court form (FL-300, FL-311 and others)\n3. ARIA reads each field and shows a confidence score\n4. Review and approve the fields\n5. Approved fields are **locked** — parents cannot edit them",
        read_time_minutes: 4, sort_order: 6,
    },
    {
        id: "s6", category: "faqs", title: "What does my subscription tier include?",
        excerpt: "Case and team limits for each plan.",
        content: "# Subscription plans\n\n| Plan | Active cases | Team members |\n| Starter | 3 | 1 user |\n| Solo | 15 | 1 user |\n| Firm | 50 | 5 |\n| Mid-size | 150 | 15 |\n| Enterprise | Unlimited | 50 |\n\nThe full feature list for your plan is in **Settings → Subscription**.",
        read_time_minutes: 2, sort_order: 7,
    },
    {
        id: "s7", category: "faqs", title: "How does ARIA flag messages?",
        excerpt: "What ARIA checks for in messages, and what happens when it flags one.",
        content: "# How ARIA flags messages\n\n## What ARIA checks for\n\n- Harassment or threats\n- Alienation language\n- Financial coercion\n- Hostile tone\n\n## When a message is flagged\n\n1. ARIA assigns a severity (low, medium, high or severe)\n2. The message is tagged with categories\n3. It appears in the case's **ARIA** tab\n4. High-severity flags create a dashboard alert",
        read_time_minutes: 3, sort_order: 8,
    },
];

const TOURS: Tour[] = [
    { id: "dashboard", label: "Dashboard tour", description: "Read alerts, counts and tasks on the dashboard.", steps: 7, page: "/professional/dashboard" },
    { id: "intake", label: "Intake center tour", description: "Send your first ARIA intake session to a client.", steps: 6, page: "/professional/intake" },
    { id: "cases", label: "Cases tour", description: "Filter, tag and bulk-manage your cases.", steps: 5, page: "/professional/cases" },
    { id: "reports", label: "Reports tour", description: "Generate a clear, printable compliance report.", steps: 5, page: "/professional/reports" },
];

// ─────────────────────────────────────────────
// Simple markdown → HTML renderer
// ─────────────────────────────────────────────
function renderMarkdown(md: string): string {
    return md
        // Article titles are already the page <h1>, so markdown headings start at h2.
        .replace(/^# (.+)$/gm, '<h2 class="font-serif text-xl font-bold text-foreground mt-6 mb-3">$1</h2>')
        .replace(/^## (.+)$/gm, '<h3 class="text-base font-semibold text-foreground mt-5 mb-2">$1</h3>')
        .replace(/^### (.+)$/gm, '<h4 class="text-sm font-semibold text-foreground mt-4 mb-1">$1</h4>')
        .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-foreground">$1</strong>')
        .replace(/\*(.+?)\*/g, '<em>$1</em>')
        .replace(/`(.+?)`/g, '<code class="bg-muted text-foreground px-1.5 py-0.5 rounded text-sm font-mono">$1</code>')
        .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2" class="text-cg-sage underline hover:text-cg-sage-dark" target="_blank" rel="noopener noreferrer">$1</a>')
        .replace(/^\| (.+) \|$/gm, (row) => {
            const cells = row.split('|').filter(Boolean).map(c => `<td class="px-3 py-2 border border-border text-sm text-foreground">${c.trim()}</td>`).join('');
            return `<tr>${cells}</tr>`;
        })
        // Wrap each run of consecutive rows in one table (previously every row became its own table).
        .replace(/(?:<tr>.*<\/tr>\n?)+/g, '<table class="w-full border-collapse border border-border rounded-lg overflow-hidden my-3 text-sm"><tbody>$&</tbody></table>')
        .replace(/^- (.+)$/gm, '<li class="text-sm text-foreground ml-4 list-disc">$1</li>')
        .replace(/^(\d+)\. (.+)$/gm, '<li class="text-sm text-foreground ml-4 list-decimal">$2</li>')
        .replace(/\n\n/g, '<br /><br />');
}

// YouTube / Vimeo embed helpers
function getEmbedUrl(url: string): string | null {
    const yt = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    if (yt) return `https://www.youtube.com/embed/${yt[1]}`;
    const vm = url.match(/vimeo\.com\/([0-9]+)/);
    if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
    return null;
}

const CATEGORY_CONFIG = {
    "getting-started": { label: "Getting started", icon: <Compass className="h-4 w-4" aria-hidden="true" />, color: "text-cg-sage-dark bg-cg-sage-subtle border-cg-sage-tint" },
    features: { label: "Features", icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" />, color: "text-cg-slate bg-cg-slate-subtle border-cg-slate-tint" },
    faqs: { label: "FAQs", icon: <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />, color: "text-cg-slate-dark bg-cg-slate-subtle border-cg-slate-tint" },
};

// ─────────────────────────────────────────────
// Main Page
// ─────────────────────────────────────────────
export default function HelpCenterPage() {
    const { token } = useProfessionalAuth();
    const router = useRouter();

    const [articles, setArticles] = useState<HelpArticle[]>(STATIC_ARTICLES);
    const [completedTours, setCompletedTours] = useState<string[]>([]);
    const [search, setSearch] = useState("");
    const [activeCategory, setActiveCategory] = useState<string>("all");
    const [selectedArticle, setSelectedArticle] = useState<HelpArticle | null>(null);

    // Load articles from DB if available
    useEffect(() => {
        if (!token) return;
        const load = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/v1/professional/help/articles?limit=50`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (res.ok) {
                    const data = await res.json();
                    if (Array.isArray(data) && data.length > 0) setArticles(data);
                }
            } catch { /* use static fallback */ }

            // Load completed tours
            try {
                const tr = await fetch(`${API_BASE}/api/v1/professional/help/tours/completed`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (tr.ok) {
                    const tours = await tr.json();
                    setCompletedTours(
                        (tours as (CompletedTour | string)[]).map((t) =>
                            typeof t === "string" ? t : t.tour_id || ""
                        )
                    );
                }
            } catch { /* tours not available yet */ }
        };
        load();
    }, [token]);

    const filtered = useMemo(() => {
        return articles
            .filter(a => {
                const matchCat = activeCategory === "all" || a.category === activeCategory;
                const matchSearch = !search ||
                    a.title.toLowerCase().includes(search.toLowerCase()) ||
                    a.excerpt?.toLowerCase().includes(search.toLowerCase()) ||
                    a.content.toLowerCase().includes(search.toLowerCase());
                return matchCat && matchSearch;
            })
            .sort((a, b) => a.sort_order - b.sort_order);
    }, [articles, activeCategory, search]);

    const startTour = (tour: Tour) => {
        // In production this would launch react-joyride. For now navigate to page with tour query param.
        router.push(`${tour.page}?tour=${tour.id}`);
    };

    if (selectedArticle) {
        const embedUrl = selectedArticle.video_url ? getEmbedUrl(selectedArticle.video_url) : null;
        const cfg = CATEGORY_CONFIG[selectedArticle.category];
        return (
            <div className="max-w-3xl mx-auto space-y-5">
                <button
                    type="button"
                    onClick={() => setSelectedArticle(null)}
                    className="flex items-center gap-1.5 min-h-11 text-sm text-muted-foreground hover:text-foreground transition-colors"
                >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    Back to the help center
                </button>

                <div>
                    <Badge variant="outline" className={`text-xs ${cfg.color} mb-3 gap-1`}>
                        {cfg.icon}
                        {cfg.label}
                    </Badge>
                    <h1 className="font-serif text-2xl font-bold text-foreground">{selectedArticle.title}</h1>
                    <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {selectedArticle.read_time_minutes} min read
                    </p>
                </div>

                {/* Video embed */}
                {embedUrl && (
                    <div className="rounded-xl overflow-hidden border border-border aspect-video">
                        <iframe
                            title={`Video: ${selectedArticle.title}`}
                            src={embedUrl}
                            className="w-full h-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                        />
                    </div>
                )}
                {selectedArticle.video_url && !embedUrl && (
                    <a href={selectedArticle.video_url} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-2 min-h-11 text-sm text-cg-sage hover:underline">
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        Watch the video (opens in a new tab)
                    </a>
                )}

                {/* Article content */}
                <Card className="border-border">
                    <CardContent className="pt-6">
                        <div
                            className="prose prose-slate max-w-none text-sm leading-relaxed"
                            dangerouslySetInnerHTML={{ __html: sanitizeHtml(renderMarkdown(selectedArticle.content)) }}
                        />
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="font-serif text-2xl font-bold text-foreground flex items-center gap-3">
                        <HelpCircle className="h-6 w-6 text-cg-sage" aria-hidden="true" />
                        Help center
                    </h1>
                    <p className="text-muted-foreground mt-1">Guides, answers and in-app tours for the Professional portal.</p>
                </div>
            </div>

            {/* Search */}
            <div className="max-w-xl space-y-1.5">
                <Label htmlFor="help-search" className="text-sm font-semibold text-foreground">Search help articles</Label>
                <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <Input
                        id="help-search"
                        type="search"
                        placeholder="e.g. compliance report"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="pl-10 border-border focus:border-cg-sage"
                    />
                </div>
            </div>

            {/* Category tabs */}
            <div className="flex gap-2 flex-wrap" role="group" aria-label="Article category">
                {[
                    { id: "all", label: "All articles", icon: <BookOpen className="h-4 w-4" aria-hidden="true" /> },
                    { id: "getting-started", label: "Getting started", icon: <Compass className="h-4 w-4" aria-hidden="true" /> },
                    { id: "features", label: "Features", icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" /> },
                    { id: "faqs", label: "FAQs", icon: <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" /> },
                ].map(tab => (
                    <button
                        type="button"
                        key={tab.id}
                        aria-pressed={activeCategory === tab.id}
                        onClick={() => { setActiveCategory(tab.id); setSearch(""); }}
                        className={`flex items-center gap-1.5 px-4 min-h-11 rounded-full text-sm font-medium border transition-colors ${activeCategory === tab.id
                            ? "bg-cg-sage text-white border-cg-sage"
                            : "bg-card text-foreground border-border hover:border-cg-sage/40"
                            }`}
                    >
                        {tab.icon}
                        {tab.label}
                    </button>
                ))}
            </div>

            <div className="grid lg:grid-cols-3 gap-6">
                {/* Articles list */}
                <div className="lg:col-span-2 space-y-3">
                    {filtered.length === 0 ? (
                        <Card className="border-dashed border-border">
                            <CardContent className="py-12 text-center">
                                <Search className="h-10 w-10 mx-auto mb-3 text-muted-foreground" aria-hidden="true" />
                                <p className="text-foreground font-medium">No articles match your search</p>
                                <p className="text-sm text-muted-foreground mt-1">Try a different search term or category.</p>
                                <Button
                                    variant="outline"
                                    className="mt-4"
                                    onClick={() => { setSearch(""); setActiveCategory("all"); }}
                                >
                                    Show all articles
                                </Button>
                            </CardContent>
                        </Card>
                    ) : (
                        filtered.map(article => {
                            const cfg = CATEGORY_CONFIG[article.category];
                            return (
                                <button
                                    type="button"
                                    key={article.id}
                                    onClick={() => setSelectedArticle(article)}
                                    className="w-full text-left group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage focus-visible:ring-offset-2"
                                >
                                    <Card className="border-border hover:border-cg-sage/40 transition-colors">
                                        <CardContent className="pt-4 pb-4">
                                            <div className="flex items-start gap-3">
                                                <span className="mt-0.5 shrink-0 text-cg-sage">
                                                    {cfg.icon}
                                                </span>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-semibold text-foreground group-hover:text-cg-sage-dark transition-colors">
                                                        {article.title}
                                                    </p>
                                                    {article.excerpt && (
                                                        <p className="text-sm text-muted-foreground mt-0.5 line-clamp-2">{article.excerpt}</p>
                                                    )}
                                                    <div className="flex items-center gap-3 mt-2">
                                                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                                                            <Clock className="h-3 w-3" aria-hidden="true" />
                                                            {article.read_time_minutes} min read
                                                        </span>
                                                        {article.video_url && (
                                                            <span className="text-xs text-cg-slate flex items-center gap-1">
                                                                <PlayCircle className="h-3 w-3" aria-hidden="true" />
                                                                Includes video
                                                            </span>
                                                        )}
                                                        <Badge variant="outline" className={`text-xs ${cfg.color}`}>
                                                            {cfg.label}
                                                        </Badge>
                                                    </div>
                                                </div>
                                                <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-cg-sage transition-colors shrink-0 mt-1" aria-hidden="true" />
                                            </div>
                                        </CardContent>
                                    </Card>
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Tours sidebar */}
                <div className="space-y-3">
                    <h2 className="text-sm font-bold text-muted-foreground">
                        In-app tours
                    </h2>
                    {TOURS.map(tour => {
                        const isDone = completedTours.includes(tour.id);
                        return (
                            <Card key={tour.id} className="border-border">
                                <CardContent className="pt-4 pb-4">
                                    <div className="flex items-start gap-3">
                                        {isDone
                                            ? <CheckCircle2 className="h-5 w-5 mt-0.5 shrink-0 text-cg-sage" aria-hidden="true" />
                                            : <PlayCircle className="h-5 w-5 mt-0.5 shrink-0 text-cg-sage" aria-hidden="true" />}
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-foreground">{tour.label}</p>
                                            <p className="text-sm text-muted-foreground mt-0.5">{tour.description}</p>
                                            <p className="text-xs text-muted-foreground mt-1">
                                                {tour.steps} steps{isDone ? " · Completed" : ""}
                                            </p>
                                        </div>
                                    </div>
                                    <Button
                                        variant={isDone ? "outline" : "default"}
                                        className="w-full mt-3 gap-1.5 text-sm"
                                        onClick={() => startTour(tour)}
                                    >
                                        <PlayCircle className="h-4 w-4" aria-hidden="true" />
                                        {`${isDone ? "Replay" : "Start"} the ${tour.label.charAt(0).toLowerCase()}${tour.label.slice(1)}`}
                                    </Button>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
