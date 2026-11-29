import { FirmDirectoryEntry } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MapPin, ShieldCheck, Video } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";

interface ProfessionalCardProps {
    firm: FirmDirectoryEntry;
    onViewProfile?: (firm: FirmDirectoryEntry) => void;
    onInvite?: (firm: FirmDirectoryEntry) => void;
}

export function ProfessionalCard({ firm, onViewProfile, onInvite }: ProfessionalCardProps) {
    const router = useRouter();

    const handleViewProfile = () => {
        if (onViewProfile) {
            onViewProfile(firm);
        } else {
            // Navigate to the firm's profile page using its slug
            router.push(`/directory/${firm.slug}`);
        }
    };

    const location = [firm.city, firm.state].filter(Boolean).join(", ");

    return (
        <Card className="overflow-hidden bg-card rounded-2xl border border-border hover:border-cg-sage/40 transition-colors flex flex-col h-full">
            {/* Media Header (wraps block media, so it stays a role="button" div) */}
            <div
                role="button"
                tabIndex={0}
                aria-label={`View ${firm.name || "firm"} profile`}
                className="relative h-48 sm:h-52 bg-muted overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cg-sage"
                onClick={handleViewProfile}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); handleViewProfile(); } }}
            >
                {firm.video_url ? (
                    <div className="absolute inset-0" aria-hidden="true">
                        {/* Muted preview video; decorative */}
                        <video
                            src={firm.video_url}
                            autoPlay
                            loop
                            muted
                            playsInline
                            className="absolute inset-0 w-full h-full object-cover motion-reduce:hidden"
                        />
                        {/* Light image scrim behind the badges */}
                        <div className="absolute inset-0 bg-black/15 z-10" />

                        {/* Video indicator */}
                        <div className="absolute bottom-3 right-3 z-20 w-10 h-10 rounded-full bg-black/50 flex items-center justify-center">
                            <Video className="w-5 h-5 text-white" />
                        </div>
                    </div>
                ) : (
                    <div className="absolute inset-0 flex items-center justify-center bg-muted p-6">
                        {firm.logo_url ? (
                            <div className="relative w-full h-full flex items-center justify-center">
                                <Image
                                    src={firm.logo_url}
                                    alt={`${firm.name} logo`}
                                    fill
                                    className="object-contain"
                                />
                            </div>
                        ) : (
                            <div className="w-20 h-20 rounded-full bg-border flex items-center justify-center" aria-hidden="true">
                                <span className="text-4xl font-bold font-serif text-muted-foreground">
                                    {firm.name.charAt(0)}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Badges Overlay */}
                <div className="absolute top-3 left-3 z-30 flex flex-col gap-2">
                    {firm.safety_vetted && (
                        <Badge className="bg-cg-sage hover:bg-cg-sage-dark text-white gap-1 border-0">
                            <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                            Safety vetted
                        </Badge>
                    )}
                    {firm.firm_type === "mediation_practice" && (
                        <Badge variant="outline" className="bg-card text-foreground border-border">
                            Mediator
                        </Badge>
                    )}
                </div>
            </div>

            <CardContent className="flex-1 p-6 space-y-4">
                <div>
                    <div className="flex justify-between items-start gap-2 mb-2">
                        <h3 className="font-bold text-xl font-serif leading-tight text-foreground">
                            {firm.name}
                        </h3>
                    </div>

                    {firm.headline && (
                        <p className="text-sm font-bold text-cg-sage mb-3">
                            {firm.headline}
                        </p>
                    )}

                    {(location || firm.zip_code) && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground font-medium mb-4">
                            <MapPin className="w-4 h-4 text-cg-sage shrink-0" aria-hidden="true" />
                            <span>{location}</span>
                            {firm.zip_code && <span aria-hidden="true">·</span>}
                            {firm.zip_code && <span>{firm.zip_code}</span>}
                        </div>
                    )}

                    {firm.description && (
                        <p className="text-sm text-muted-foreground line-clamp-3 leading-relaxed">
                            {firm.description}
                        </p>
                    )}
                </div>

                {firm.practice_areas && firm.practice_areas.length > 0 && (
                    <ul className="flex flex-wrap gap-2 pt-2" aria-label="Practice areas">
                        {firm.practice_areas.slice(0, 3).map((area) => (
                            <li key={area} className="px-3 py-1 rounded-full bg-cg-sage-subtle text-cg-sage-dark text-xs font-bold border border-cg-sage/10">
                                {area}
                            </li>
                        ))}
                        {firm.practice_areas.length > 3 && (
                            <li className="px-3 py-1 rounded-full bg-muted text-muted-foreground text-xs font-bold">
                                <span aria-hidden="true">+{firm.practice_areas.length - 3}</span>
                                <span className="sr-only">and {firm.practice_areas.length - 3} more</span>
                            </li>
                        )}
                    </ul>
                )}
            </CardContent>

            <CardFooter className="p-5 pt-0 mt-auto flex flex-row gap-2">
                <Button
                    variant="default"
                    className="flex-1 rounded-full font-bold"
                    onClick={handleViewProfile}
                >
                    View profile<span className="sr-only"> of {firm.name}</span>
                </Button>
                {onInvite && (
                    <Button
                        variant="outline"
                        className="flex-shrink-0 px-6 rounded-full border-2 border-cg-sage text-cg-sage hover:bg-cg-sage-subtle font-bold"
                        onClick={(e) => { e.stopPropagation(); onInvite(firm); }}
                    >
                        Invite firm<span className="sr-only">: {firm.name}</span>
                    </Button>
                )}
            </CardFooter>
        </Card>
    );
}
