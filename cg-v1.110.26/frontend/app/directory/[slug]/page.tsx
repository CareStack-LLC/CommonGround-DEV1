"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { familyFilesAPI, FirmPublicProfile, getImageUrl } from "@/lib/api";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import {
    MapPin,
    Globe,
    Mail,
    Phone,
    ShieldCheck,
    Award,
    BookOpen,
    Clock,
    CreditCard,
    CheckCircle2,
    ArrowLeft,
    AlertCircle,
    Loader2,
} from "lucide-react";
import Image from "next/image";

const TAB_TRIGGER =
    "rounded-none border-b-2 border-transparent data-[state=active]:border-cg-sage data-[state=active]:shadow-none px-0 py-3 min-h-11 font-medium bg-transparent";

function plural(n: number, one: string, many: string) {
    return `${n} ${n === 1 ? one : many}`;
}

export default function ProfessionalProfilePage() {
    const params = useParams();
    const searchParams = useSearchParams();
    const router = useRouter();
    const slug = params.slug as string;
    const familyFileId = searchParams?.get('familyFileId');

    const [firm, setFirm] = useState<FirmPublicProfile | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [inviting, setInviting] = useState(false);
    const [inviteError, setInviteError] = useState<string | null>(null);

    useEffect(() => {
        async function fetchFirm() {
            try {
                setLoading(true);
                const data = await familyFilesAPI.getFirmProfile(slug);
                setFirm(data);
            } catch (err) {
                console.error("Failed to fetch firm profile:", err);
                setError("We couldn't load this profile. It may have been removed. Go back to the directory to find another firm.");
            } finally {
                setLoading(false);
            }
        }

        if (slug) {
            fetchFirm();
        }
    }, [slug]);

    const handleInviteKey = async () => {
        if (!familyFileId || !firm) return;
        try {
            setInviting(true);
            setInviteError(null);
            await familyFilesAPI.inviteProfessional(familyFileId, {
                firm_id: firm.id,
            });
            // Redirect back to directory with success flag
            router.push(`/find-professionals?familyFileId=${familyFileId}&invited=true`);
        } catch (error) {
            console.error("Failed to invite:", error);
            setInviteError("We couldn't send the invitation. Check your connection and try again.");
        } finally {
            setInviting(false);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center gap-3 text-muted-foreground" role="status" aria-live="polite">
                <Loader2 className="h-8 w-8 animate-spin text-cg-sage" aria-hidden="true" />
                Loading firm profile…
            </div>
        );
    }

    if (error || !firm) {
        return (
            <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 text-center">
                <h1 className="text-2xl font-bold font-serif text-foreground mb-2">Profile not found</h1>
                <p className="text-muted-foreground mb-6 max-w-md">{error || "We couldn't find this profile. Go back to the directory to find another firm."}</p>
                <Button onClick={() => router.push('/find-professionals')}>
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to the directory
                </Button>
            </div>
        );
    }

    const contactHref = firm.email ? `mailto:${firm.email}` : firm.phone ? `tel:${firm.phone}` : null;
    const contactLabel = firm.email ? "Email this firm" : "Call this firm";

    const inviteButtonLabel = inviting ? "Sending invitation…" : "Invite this firm";

    return (
        <div className="min-h-screen bg-background pb-24 md:pb-20">
            {/* Hero Section */}
            <div className="relative h-72 md:h-80 w-full overflow-hidden bg-cg-sage-deep">
                {firm.video_url && (
                    <div className="absolute inset-0" aria-hidden="true">
                        {/* Muted, looping background video; decorative */}
                        <video
                            src={firm.video_url}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="absolute inset-0 w-full h-full object-cover opacity-80 motion-reduce:hidden"
                        />
                        {/* Image scrim so white text stays readable */}
                        <div className="absolute inset-0 bg-black/50 z-10" />
                    </div>
                )}

                {/* Back Button */}
                <div className="absolute top-6 left-6 z-30">
                    <Button
                        variant="ghost"
                        className="text-white hover:bg-white/20 hover:text-white rounded-full"
                        onClick={() => router.back()}
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back
                    </Button>
                </div>

                <div className="absolute inset-0 z-20 flex flex-col justify-end p-6 md:p-12 container mx-auto">
                    <div className="flex flex-col md:flex-row gap-6 items-start md:items-end">
                        <div className="relative w-28 h-28 md:w-36 md:h-36 rounded-2xl bg-card p-3 shrink-0 overflow-hidden border border-border">
                            {firm.logo_url ? (
                                <Image
                                    src={firm.logo_url}
                                    alt={`${firm.name} logo`}
                                    fill
                                    className="object-contain p-3"
                                />
                            ) : (
                                <div className="w-full h-full flex items-center justify-center bg-muted text-4xl font-bold text-muted-foreground" aria-hidden="true">
                                    {firm.name.charAt(0)}
                                </div>
                            )}
                        </div>

                        <div className="flex-1 text-white pb-2">
                            <div className="flex items-center gap-3 mb-2">
                                <h1 className="text-3xl md:text-5xl font-bold font-serif tracking-tight">{firm.name}</h1>
                                {firm.safety_vetted && (
                                    <Badge className="bg-cg-sage text-white border-0">
                                        <ShieldCheck className="w-3 h-3 mr-1" aria-hidden="true" /> Vetted
                                    </Badge>
                                )}
                            </div>

                            {firm.headline && (
                                <p className="text-xl text-white font-medium mb-4 max-w-2xl">
                                    {firm.headline}
                                </p>
                            )}

                            <div className="flex flex-wrap gap-4 text-sm text-white">
                                {(firm.city || firm.state) && (
                                    <div className="flex items-center gap-1.5">
                                        <MapPin className="w-4 h-4" aria-hidden="true" />
                                        {[firm.city, firm.state].filter(Boolean).join(", ")}
                                    </div>
                                )}
                                {firm.firm_type && (
                                    <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/15 text-sm capitalize">
                                        {firm.firm_type.replace('_', ' ')}
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="hidden md:flex gap-3 pb-2">
                            {familyFileId ? (
                                <Button
                                    size="lg"
                                    className="rounded-full font-bold px-8"
                                    onClick={handleInviteKey}
                                    disabled={inviting}
                                >
                                    {inviteButtonLabel}
                                </Button>
                            ) : contactHref ? (
                                <a
                                    href={contactHref}
                                    className={cn(buttonVariants({ size: "lg" }), "bg-card text-foreground hover:bg-muted rounded-full font-bold px-8")}
                                >
                                    {contactLabel}
                                </a>
                            ) : null}
                            {firm.website && (
                                <a
                                    href={firm.website}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={cn(buttonVariants({ variant: "outline", size: "lg" }), "border-white/60 text-white hover:bg-white/15 hover:text-white rounded-full font-bold px-6")}
                                >
                                    <Globe className="w-4 h-4" aria-hidden="true" /> Visit website
                                    <span className="sr-only"> (opens in a new tab)</span>
                                </a>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {inviteError && (
                <div className="container mx-auto px-4 pt-6">
                    <p role="alert" className="flex items-center gap-2 rounded-xl border border-cg-error-subtle bg-cg-error-subtle px-4 py-3 text-sm text-cg-error-dark">
                        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {inviteError}
                    </p>
                </div>
            )}

            <div className="container mx-auto px-4 py-8 md:flex gap-8">
                {/* Main Content */}
                <div className="flex-1 min-w-0">
                    <Tabs defaultValue="overview" className="space-y-6">
                        <TabsList className="w-full justify-start border-b rounded-none h-auto p-0 bg-transparent gap-6">
                            <TabsTrigger value="overview" className={TAB_TRIGGER}>
                                Overview
                            </TabsTrigger>
                            <TabsTrigger value="team" className={TAB_TRIGGER}>
                                Team <Badge variant="secondary" className="ml-2 h-5 px-1.5 min-w-[1.25rem]">{firm.professionals?.length || 0}</Badge>
                            </TabsTrigger>
                            <TabsTrigger value="services" className={TAB_TRIGGER}>
                                Programs and services
                            </TabsTrigger>
                        </TabsList>

                        {/* OVERVIEW TAB */}
                        <TabsContent value="overview" className="space-y-6">
                            <Card className="bg-card rounded-2xl border border-border">
                                <CardHeader className="pb-4">
                                    <CardTitle className="text-2xl font-serif text-foreground">About this firm</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-4">
                                    <div className="max-w-none text-foreground">
                                        {firm.description ? (
                                            <p className="whitespace-pre-line leading-relaxed">{firm.description}</p>
                                        ) : (
                                            <p className="text-muted-foreground">This firm hasn&apos;t added a description yet.</p>
                                        )}
                                    </div>

                                    {firm.practice_areas && firm.practice_areas.length > 0 && (
                                        <div className="pt-4 border-t border-border">
                                            <h2 className="font-semibold mb-3 flex items-center gap-2">
                                                <BookOpen className="w-4 h-4 text-cg-sage" aria-hidden="true" /> Practice areas
                                            </h2>
                                            <div className="flex flex-wrap gap-2">
                                                {firm.practice_areas.map((area) => (
                                                    <Badge key={area} variant="secondary" className="px-3 py-1 font-normal text-sm">
                                                        {area}
                                                    </Badge>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {firm.social_links && Object.keys(firm.social_links).length > 0 && (
                                        <div className="pt-4 border-t border-border">
                                            <h2 className="font-semibold mb-3">Elsewhere online</h2>
                                            <div className="flex flex-wrap gap-4">
                                                {Object.entries(firm.social_links)
                                                    .filter(([, url]) => typeof url === 'string' && url.length > 0)
                                                    .map(([platform, url]) => (
                                                        <a
                                                            key={platform}
                                                            href={url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="text-muted-foreground hover:text-cg-sage transition-colors capitalize text-sm flex items-center gap-1 min-h-11"
                                                        >
                                                            <Globe className="w-4 h-4" aria-hidden="true" /> {platform}
                                                            <span className="sr-only"> (opens in a new tab)</span>
                                                        </a>
                                                    ))}
                                            </div>
                                        </div>
                                    )}
                                </CardContent>
                            </Card>
                        </TabsContent>

                        {/* TEAM TAB */}
                        <TabsContent value="team" className="space-y-6">
                            <div className="grid grid-cols-1 gap-6">
                                {firm.professionals && firm.professionals.length > 0 ? (
                                    firm.professionals.map((pro) => (
                                        <Card key={pro.id} className="overflow-hidden bg-card rounded-2xl border border-border">
                                            <div className="flex flex-col sm:flex-row">
                                                <div className="w-full sm:w-56 bg-muted flex flex-col items-center justify-center p-8 border-b sm:border-b-0 sm:border-r border-border">
                                                    <Avatar className="w-28 h-28 mb-4 border-4 border-card">
                                                        {pro.headshot_url ? (
                                                            <AvatarImage
                                                                src={getImageUrl(pro.headshot_url) || undefined}
                                                                alt={`${pro.user_first_name ?? ""} ${pro.user_last_name ?? ""}`.trim() || "Professional headshot"}
                                                            />
                                                        ) : null}
                                                        <AvatarFallback className="bg-cg-sage-subtle text-cg-sage text-3xl font-bold font-serif">
                                                            {pro.user_first_name?.charAt(0)}{pro.user_last_name?.charAt(0)}
                                                        </AvatarFallback>
                                                    </Avatar>
                                                    {pro.license_verified && (
                                                        <Badge variant="outline" className="bg-card text-cg-sage-dark border-cg-sage-subtle text-xs gap-1 px-2">
                                                            <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> License verified
                                                        </Badge>
                                                    )}
                                                </div>
                                                <div className="flex-1 p-8">
                                                    <div className="flex justify-between items-start mb-2">
                                                        <div>
                                                            <h2 className="font-bold text-2xl font-serif text-foreground">
                                                                {pro.user_first_name} {pro.user_last_name}
                                                            </h2>
                                                            <p className="text-sm text-cg-sage font-bold mt-1 capitalize">{pro.headline || pro.professional_type.replace('_', ' ')}</p>
                                                        </div>
                                                        {pro.hourly_rate && (
                                                            <div className="text-right">
                                                                <div className="text-sm font-bold text-foreground">{pro.hourly_rate}</div>
                                                                <div className="text-sm text-muted-foreground">per hour</div>
                                                            </div>
                                                        )}
                                                    </div>

                                                    <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                                                        {pro.bio || "No biography added yet."}
                                                    </p>

                                                    <div className="flex flex-wrap gap-y-2 gap-x-6 text-sm text-muted-foreground">
                                                        {pro.years_experience ? (
                                                            <div className="flex items-center gap-1.5">
                                                                <Clock className="w-4 h-4" aria-hidden="true" />
                                                                {plural(pro.years_experience, "year", "years")} of experience
                                                            </div>
                                                        ) : null}
                                                        {pro.languages && pro.languages.length > 0 && (
                                                            <div className="flex items-center gap-1.5">
                                                                <Globe className="w-4 h-4" aria-hidden="true" />
                                                                <span className="sr-only">Languages:</span>
                                                                {pro.languages.join(", ")}
                                                            </div>
                                                        )}
                                                        {pro.awards && pro.awards.length > 0 && (
                                                            <div className="flex items-center gap-1.5">
                                                                <Award className="w-4 h-4 text-cg-amber" aria-hidden="true" />
                                                                {plural(pro.awards.length, "award", "awards")}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </Card>
                                    ))
                                ) : (
                                    <div className="text-center py-12 bg-muted rounded-2xl">
                                        <p className="text-muted-foreground">This firm hasn&apos;t listed any professionals publicly yet.</p>
                                    </div>
                                )}
                            </div>
                        </TabsContent>

                        {/* PROGRAMS & SERVICES TAB */}
                        <TabsContent value="services" className="space-y-6">
                            <Card className="bg-card rounded-2xl border border-border">
                                <CardHeader className="pb-4">
                                    <CardTitle className="text-2xl font-serif text-foreground">Programs and fees</CardTitle>
                                </CardHeader>
                                <CardContent className="space-y-6">
                                    <div className="grid sm:grid-cols-2 gap-4">
                                        <div className="p-4 bg-muted rounded-2xl border border-border flex flex-col gap-2">
                                            <span className="font-bold text-foreground">Payment plans</span>
                                            <span className="text-muted-foreground font-medium">
                                                {firm.payment_plans_available ? "Available on request" : "Ask the firm"}
                                            </span>
                                        </div>
                                        <div className="p-4 bg-muted rounded-2xl border border-border flex flex-col gap-2">
                                            <span className="font-bold text-foreground">Nonprofit partnerships</span>
                                            <span className="text-muted-foreground font-medium">
                                                {firm.works_with_nonprofits ? "Works with nonprofit programs" : "Not specified"}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="pt-4 mt-2">
                                        <h2 className="font-semibold mb-3 flex items-center gap-2">
                                            <CreditCard className="w-4 h-4 text-cg-sage" aria-hidden="true" /> Payment methods accepted
                                        </h2>
                                        <div className="flex flex-wrap gap-2">
                                            {firm.accepted_payment_methods && firm.accepted_payment_methods.length > 0 ? (
                                                firm.accepted_payment_methods.map(method => (
                                                    <Badge key={method} variant="outline" className="text-foreground">{method}</Badge>
                                                ))
                                            ) : (
                                                <span className="text-muted-foreground text-sm">Ask the firm which payment methods it accepts.</span>
                                            )}
                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        </TabsContent>
                    </Tabs>
                </div>

                {/* Sidebar */}
                <div className="w-full md:w-80 space-y-6 mt-8 md:mt-0 shrink-0">
                    <Card className="bg-card rounded-2xl border border-border">
                        <CardHeader className="pb-4">
                            <CardTitle className="text-xl font-serif text-foreground">Contact information</CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            {firm.phone && (
                                <div className="flex items-start gap-3">
                                    <Phone className="w-4 h-4 text-muted-foreground mt-1" aria-hidden="true" />
                                    <div>
                                        <p className="text-sm text-muted-foreground font-medium">Phone</p>
                                        <a href={`tel:${firm.phone}`} className="text-sm font-medium hover:text-cg-sage">{firm.phone}</a>
                                    </div>
                                </div>
                            )}

                            {firm.email && (
                                <div className="flex items-start gap-3">
                                    <Mail className="w-4 h-4 text-muted-foreground mt-1" aria-hidden="true" />
                                    <div className="min-w-0">
                                        <p className="text-sm text-muted-foreground font-medium">Email</p>
                                        <a href={`mailto:${firm.email}`} className="text-sm font-medium hover:text-cg-sage truncate block w-full">{firm.email}</a>
                                    </div>
                                </div>
                            )}

                            {firm.website && (
                                <div className="flex items-start gap-3">
                                    <Globe className="w-4 h-4 text-muted-foreground mt-1" aria-hidden="true" />
                                    <div>
                                        <p className="text-sm text-muted-foreground font-medium">Website</p>
                                        <a href={firm.website} target="_blank" rel="noopener noreferrer" className="text-sm font-medium hover:text-cg-sage break-all">
                                            {firm.website.replace(/^https?:\/\//, '')}
                                            <span className="sr-only"> (opens in a new tab)</span>
                                        </a>
                                    </div>
                                </div>
                            )}

                            {(familyFileId || contactHref) && (
                                <div className="pt-6 mt-2 border-t border-border">
                                    {familyFileId ? (
                                        <Button
                                            className="w-full rounded-full font-bold h-12"
                                            onClick={handleInviteKey}
                                            disabled={inviting}
                                        >
                                            {inviteButtonLabel}
                                        </Button>
                                    ) : contactHref ? (
                                        <a
                                            href={contactHref}
                                            className={cn(buttonVariants({ variant: "outline" }), "w-full rounded-full font-bold h-12 border-cg-sage text-cg-sage hover:bg-cg-sage-subtle")}
                                        >
                                            {contactLabel}
                                        </a>
                                    ) : null}
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card className="bg-cg-sage-subtle border border-cg-sage-subtle rounded-2xl">
                        <CardContent className="p-5 flex items-start gap-4">
                            <ShieldCheck className="w-6 h-6 text-cg-sage shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="text-sm">
                                <h2 className="font-bold text-foreground mb-1">Data protection</h2>
                                <p className="text-foreground text-sm leading-relaxed">
                                    Communications with this firm through CommonGround are encrypted in transit.
                                </p>
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>

            {/* Mobile Bottom Action Bar */}
            {(familyFileId || contactHref) && (
                <div className="md:hidden fixed bottom-0 left-0 right-0 p-4 bg-card border-t border-border z-40">
                    {familyFileId ? (
                        <Button
                            className="w-full rounded-full font-bold h-12"
                            onClick={handleInviteKey}
                            disabled={inviting}
                        >
                            {inviteButtonLabel}
                        </Button>
                    ) : contactHref ? (
                        <a
                            href={contactHref}
                            className={cn(buttonVariants(), "w-full rounded-full font-bold h-12")}
                        >
                            {contactLabel}
                        </a>
                    ) : null}
                </div>
            )}
        </div>
    );
}
