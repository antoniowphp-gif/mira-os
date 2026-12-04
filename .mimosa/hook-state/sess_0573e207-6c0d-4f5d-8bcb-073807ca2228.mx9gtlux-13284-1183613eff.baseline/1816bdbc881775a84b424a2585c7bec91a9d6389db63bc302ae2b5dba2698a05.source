import {
  CloudFilled,
  FeedFilled,
  GlobeFilled,
  type IconType,
  MessageCircleFilled,
} from "@/components/ui/icons";

type MiraAppVisual = { Icon: IconType; className: string };

// Local glyph + tint for MiraApps that ship no real logo — without this they
// fall back to the generic MiraOS favicon (a bare orange arc that reads as a
// spinner). Keyed by holaAppId; the glyph reflects the app's function and the
// colour stays muted (one calm hue each, no brand orange/red).
const MIRA_APP_VISUALS: Record<string, MiraAppVisual> = {
  // Nutstore (坚果云) — cloud file storage.
  jianguoyun: { Icon: CloudFilled, className: "text-sky-500" },
  // Chat — conversational agent.
  chat: { Icon: MessageCircleFilled, className: "text-emerald-500" },
  // HolaFeed — AI-curated news/research feed.
  holafeed: { Icon: FeedFilled, className: "text-amber-500" },
  // Fiat — god-simulator over a synthetic world.
  fiat: { Icon: GlobeFilled, className: "text-violet-500" },
};

export function getMiraAppVisual(
  holaAppId: string | null | undefined,
): MiraAppVisual | null {
  if (!holaAppId) return null;
  return MIRA_APP_VISUALS[holaAppId] ?? null;
}
