import { markingTextColor, type RulesConfig } from "@aws-diagrammer/shared";

export type MarkingBannerProps = Readonly<{
  markings: RulesConfig["markings"] | undefined;
  position: "top" | "bottom";
}>;

/**
 * The classification marking from the active rules file (spec,
 * "Classification markings"). The background is the configured color; the
 * text is black or white, whichever contrasts more (decision F4). Hidden when
 * markings are disabled.
 */
const MarkingBanner = ({ markings, position }: MarkingBannerProps) =>
  markings === undefined || !markings.enabled ? null : (
    <section
      className={`marking-banner marking-banner--${position}`}
      aria-label={`Classification marking, ${position}`}
      style={{ backgroundColor: markings.color, color: markingTextColor(markings.color) }}
    >
      {markings.text}
    </section>
  );

export default MarkingBanner;
