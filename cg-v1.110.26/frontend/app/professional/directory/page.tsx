"use client";

import { useState, useEffect, useCallback } from "react";
import {
    Search,
    MapPin,
    Star,
    CheckCircle2,
    Filter,
    Users,
    Briefcase,
    Globe,
    DollarSign,
    Award,
    LayoutGrid,
    List as ListIcon,
    Scale,
    ChevronDown,
    ChevronUp,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface DirectoryProfile {
    id: string;
    professional_type: string;
    headline: string | null;
    bio: string | null;
    license_state: string | null;
    license_verified: boolean;
    practice_areas: string[] | null;
    languages: string[] | null;
    hourly_rate: string | null;
    years_experience: number | null;
    consultation_fee: string | null;
    is_featured: boolean;
    office_address: string | null;
    jurisdictions: string[] | null;
}

const PROFESSIONAL_TYPE_INFO: Record<string, { label: string; color: string }> = {
    attorney: { label: "Attorney", color: "bg-background text-foreground border border-foreground/30" },
    paralegal: { label: "Paralegal", color: "bg-cg-slate-subtle text-cg-slate-dark border border-cg-slate/30" },
    mediator: { label: "Mediator", color: "bg-cg-slate-tint text-cg-slate-deep border border-cg-slate-deep/30" },
    parenting_coordinator: { label: "Parenting coordinator", color: "bg-cg-sage-subtle text-cg-sage-deep border border-cg-sage-deep/30" },
    intake_coordinator: { label: "Intake coordinator", color: "bg-cg-slate-tint text-cg-slate-deep border border-cg-slate-deep/30" },
    practice_admin: { label: "Practice administrator", color: "bg-muted text-foreground border border-border" },
};

const US_STATES = [
    "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA", "HI", "ID", "IL", "IN", "IA",
    "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
    "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT",
    "VA", "WA", "WV", "WI", "WY",
];

export default function ProfessionalDirectoryPage() {
    const [profiles, setProfiles] = useState<DirectoryProfile[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

    // Filters ("" means no filter)
    const [searchQuery, setSearchQuery] = useState("");
    const [stateFilter, setStateFilter] = useState("");
    const [typeFilter, setTypeFilter] = useState("");
    const [featuredOnly, setFeaturedOnly] = useState(false);
    const [showFilters, setShowFilters] = useState(false);

    const fetchProfiles = useCallback(async () => {
        setIsLoading(true);
        setLoadError(false);
        try {
            const params = new URLSearchParams();
            if (searchQuery) params.set("query", searchQuery);
            if (stateFilter) params.set("state", stateFilter);
            if (typeFilter) params.set("professional_type", typeFilter);
            if (featuredOnly) params.set("featured_only", "true");
            params.set("limit", "50");

            const res = await fetch(`${API_BASE}/api/v1/professional/directory/professionals?${params}`, {});
            if (res.ok) {
                const data = await res.json();
                setProfiles(data.items || []);
            } else {
                setLoadError(true);
            }
        } catch (err) {
            console.error("Error fetching directory:", err);
            setLoadError(true);
        } finally {
            setIsLoading(false);
        }
    }, [searchQuery, stateFilter, typeFilter, featuredOnly]);

    useEffect(() => {
        const timer = setTimeout(fetchProfiles, 300);
        return () => clearTimeout(timer);
    }, [fetchProfiles]);

    const clearFilters = () => {
        setStateFilter("");
        setTypeFilter("");
        setFeaturedOnly(false);
        setSearchQuery("");
    };

    return (
        <div className="space-y-6">

            {/* Header */}
            <div className="rounded-2xl bg-card border border-border px-8 py-8">
                <div className="flex items-start gap-5">
                    <Scale className="h-8 w-8 text-cg-sage shrink-0 mt-1" strokeWidth={1.5} aria-hidden="true" />
                    <div>
                        <h1 className="font-serif text-3xl lg:text-4xl font-bold text-foreground leading-tight tracking-tight">
                            Professional directory
                        </h1>
                        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                            Family law attorneys, mediators and parenting coordinators listed on CommonGround.
                            A &ldquo;License verified&rdquo; label means the license was checked.
                        </p>
                    </div>
                </div>
            </div>

            {/* Search Bar */}
            <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[16rem] space-y-1.5">
                    <label htmlFor="directory-search" className="text-sm font-semibold text-foreground">
                        Search the directory
                    </label>
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <Input
                            id="directory-search"
                            type="search"
                            placeholder="Name, headline or specialty"
                            className="pl-10 h-11 border border-border focus:border-foreground focus:ring-foreground"
                            value={searchQuery}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
                        />
                    </div>
                </div>
                <Button
                    variant="outline"
                    aria-expanded={showFilters}
                    aria-controls="directory-filters"
                    className={showFilters ? "bg-background border-foreground/30" : ""}
                    onClick={() => setShowFilters(!showFilters)}
                >
                    <Filter className="h-4 w-4 mr-2" aria-hidden="true" />
                    {showFilters ? "Hide filters" : "Show filters"}
                    {showFilters
                        ? <ChevronUp className="h-4 w-4 ml-1" aria-hidden="true" />
                        : <ChevronDown className="h-4 w-4 ml-1" aria-hidden="true" />}
                </Button>
                <div className="hidden sm:flex border border-border rounded-xl overflow-hidden" role="group" aria-label="Result layout">
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Show as grid"
                        aria-pressed={viewMode === "grid"}
                        className={`rounded-none ${viewMode === "grid" ? "bg-background" : ""}`}
                        onClick={() => setViewMode("grid")}
                    >
                        <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Show as list"
                        aria-pressed={viewMode === "list"}
                        className={`rounded-none ${viewMode === "list" ? "bg-background" : ""}`}
                        onClick={() => setViewMode("list")}
                    >
                        <ListIcon className="h-4 w-4" aria-hidden="true" />
                    </Button>
                </div>
            </div>

            {/* Filters */}
            {showFilters && (
                <Card id="directory-filters" className="border border-border bg-card">
                    <CardContent className="pt-4 pb-4">
                        <div className="grid sm:grid-cols-4 gap-3">
                            <div>
                                <label htmlFor="directory-state" className="text-sm font-semibold text-foreground block mb-1.5">License state</label>
                                <Select
                                    value={stateFilter || "all"}
                                    onValueChange={(v) => setStateFilter(v === "all" ? "" : v)}
                                >
                                    <SelectTrigger id="directory-state" className="h-11 bg-card border border-border"><SelectValue placeholder="All states" /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">All states</SelectItem>
                                        {US_STATES.map((s) => (
                                            <SelectItem key={s} value={s}>{s}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div>
                                <label htmlFor="directory-type" className="text-sm font-semibold text-foreground block mb-1.5">Professional type</label>
                                <Select
                                    value={typeFilter || "all"}
                                    onValueChange={(v) => setTypeFilter(v === "all" ? "" : v)}
                                >
                                    <SelectTrigger id="directory-type" className="h-11 bg-card border border-border"><SelectValue placeholder="All types" /></SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">All types</SelectItem>
                                        {Object.entries(PROFESSIONAL_TYPE_INFO).map(([k, v]) => (
                                            <SelectItem key={k} value={k}>{v.label}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex items-end">
                                <Button
                                    variant={featuredOnly ? "default" : "outline"}
                                    aria-pressed={featuredOnly}
                                    onClick={() => setFeaturedOnly(!featuredOnly)}
                                >
                                    <Star className="h-4 w-4 mr-1.5" strokeWidth={2} aria-hidden="true" />
                                    Featured only
                                </Button>
                            </div>
                            <div className="flex items-end">
                                <Button variant="ghost" onClick={clearFilters}>
                                    Clear search and filters
                                </Button>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Results */}
            {isLoading ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12" role="status">
                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-cg-sage" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">Loading the professional directory…</p>
                </div>
            ) : loadError ? (
                <Card>
                    <CardContent className="py-12 text-center" role="alert">
                        <h2 className="text-lg font-medium text-foreground mb-2">We couldn&apos;t load the directory</h2>
                        <p className="text-muted-foreground mb-4">Check your connection and try again.</p>
                        <Button variant="outline" onClick={fetchProfiles}>Try again</Button>
                    </CardContent>
                </Card>
            ) : profiles.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" aria-hidden="true" />
                        <h2 className="text-lg font-medium text-foreground mb-2">No professionals match your search</h2>
                        <p className="text-muted-foreground mb-4">
                            Professionals who match your search and filters appear here.
                        </p>
                        <Button variant="outline" onClick={clearFilters}>Clear search and filters</Button>
                    </CardContent>
                </Card>
            ) : (
                <>
                    <p className="text-sm text-muted-foreground" role="status">
                        {profiles.length} {profiles.length === 1 ? "professional" : "professionals"} found
                    </p>

                    {viewMode === "grid" ? (
                        <ul className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {profiles.map((p) => (
                                <li key={p.id}><ProfileCard profile={p} /></li>
                            ))}
                        </ul>
                    ) : (
                        <ul className="space-y-3">
                            {profiles.map((p) => (
                                <li key={p.id}><ProfileListItem profile={p} /></li>
                            ))}
                        </ul>
                    )}
                </>
            )}
        </div>
    );
}

function hasExperience(profile: DirectoryProfile): profile is DirectoryProfile & { years_experience: number } {
    return typeof profile.years_experience === "number" && profile.years_experience > 0;
}

// ---- Profile Card (Grid View) ----
function ProfileCard({ profile }: { profile: DirectoryProfile }) {
    const typeInfo = PROFESSIONAL_TYPE_INFO[profile.professional_type] || {
        label: profile.professional_type,
        color: "bg-muted text-foreground",
    };

    return (
        <Card className={`h-full ${profile.is_featured ? "border-2 border-cg-amber/60" : ""}`}>
            <CardContent className="pt-5">
                {/* Featured Badge */}
                {profile.is_featured && (
                    <div className="flex items-center gap-1.5 mb-3">
                        <Badge className="bg-cg-amber-subtle text-cg-amber-deep border border-cg-amber/30 text-xs font-semibold">
                            <Star className="h-3 w-3 mr-1 fill-current" aria-hidden="true" />
                            Featured professional
                        </Badge>
                    </div>
                )}

                {/* Profile Header */}
                <div className="flex items-start gap-3 mb-3">
                    <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center text-muted-foreground" aria-hidden="true">
                        <Briefcase className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <Badge className={`${typeInfo.color} text-xs mb-1`}>
                            {typeInfo.label}
                        </Badge>
                        {profile.headline && (
                            <h3 className="text-sm font-semibold text-foreground line-clamp-2 leading-tight">
                                {profile.headline}
                            </h3>
                        )}
                    </div>
                </div>

                {/* Bio */}
                {profile.bio && (
                    <p className="text-sm text-muted-foreground line-clamp-3 mb-3 leading-relaxed">
                        {profile.bio}
                    </p>
                )}

                {/* Details */}
                <ul className="space-y-1.5">
                    {profile.license_state && (
                        <li className="flex items-center gap-2 text-sm text-muted-foreground">
                            <MapPin className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                            <span>{`Licensed in ${profile.license_state}`}</span>
                            {profile.license_verified && (
                                <span className="flex items-center gap-0.5 text-cg-sage-dark">
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> License verified
                                </span>
                            )}
                        </li>
                    )}
                    {hasExperience(profile) && (
                        <li className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Award className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                            <span>{profile.years_experience} {profile.years_experience === 1 ? "year" : "years"} of experience</span>
                        </li>
                    )}
                    {profile.hourly_rate && (
                        <li className="flex items-center gap-2 text-sm text-muted-foreground">
                            <DollarSign className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                            <span>{profile.hourly_rate} per hour</span>
                            {profile.consultation_fee && (
                                <span>· {profile.consultation_fee} consultation</span>
                            )}
                        </li>
                    )}
                    {profile.languages && profile.languages.length > 0 && (
                        <li className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Globe className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                            <span>{profile.languages.join(", ")}</span>
                        </li>
                    )}
                </ul>

                {/* Practice Areas */}
                {profile.practice_areas && profile.practice_areas.length > 0 && (
                    <ul className="flex flex-wrap gap-1 mt-3" aria-label="Practice areas">
                        {profile.practice_areas.slice(0, 3).map((area) => (
                            <li key={area}>
                                <Badge variant="outline" className="text-xs px-2 py-0.5">
                                    {area}
                                </Badge>
                            </li>
                        ))}
                        {profile.practice_areas.length > 3 && (
                            <li>
                                <Badge variant="outline" className="text-xs px-2 py-0.5 text-muted-foreground">
                                    {profile.practice_areas.length - 3} more
                                </Badge>
                            </li>
                        )}
                    </ul>
                )}
            </CardContent>
        </Card>
    );
}

// ---- Profile List Item (List View) ----
function ProfileListItem({ profile }: { profile: DirectoryProfile }) {
    const typeInfo = PROFESSIONAL_TYPE_INFO[profile.professional_type] || {
        label: profile.professional_type,
        color: "bg-muted text-foreground",
    };

    return (
        <Card className={profile.is_featured ? "border-2 border-cg-amber/60" : ""}>
            <CardContent className="py-4">
                <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-xl bg-muted flex items-center justify-center text-muted-foreground flex-shrink-0" aria-hidden="true">
                        <Briefcase className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <Badge className={`${typeInfo.color} text-xs`}>{typeInfo.label}</Badge>
                            {profile.is_featured && (
                                <Badge className="bg-cg-amber-subtle text-cg-amber-deep border-0 text-xs">
                                    <Star className="h-3 w-3 mr-0.5 fill-current" aria-hidden="true" /> Featured
                                </Badge>
                            )}
                            {profile.license_verified && (
                                <span className="flex items-center gap-0.5 text-xs text-cg-sage-dark">
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> License verified
                                </span>
                            )}
                        </div>
                        {profile.headline && (
                            <p className="text-sm font-medium text-foreground mt-0.5 truncate">{profile.headline}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-sm text-muted-foreground">
                            {profile.license_state && (
                                <span className="flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden="true" /> {`Licensed in ${profile.license_state}`}</span>
                            )}
                            {hasExperience(profile) && (
                                <span>{profile.years_experience} {profile.years_experience === 1 ? "year" : "years"} of experience</span>
                            )}
                            {profile.hourly_rate && <span>{profile.hourly_rate} per hour</span>}
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
