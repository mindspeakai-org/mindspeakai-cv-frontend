import { CATEGORIES, placeBox, type Category, type Observation } from "@/lib/scene";

/** Bright enough to see on any picture, with dark text on top. */
export const COLOURS: Record<Category, string> = {
  people: "#4ade80",
  objects: "#fbbf24",
  pets: "#c084fc",
};

/**
 * Draws what was found over the picture. Put it inside the box that holds the video, which must
 * have the video's shape, as CameraView does.
 */
export function DetectionOverlay({
  observation,
  shown,
  confidence,
  mirrored,
}: {
  observation: Observation;
  shown: Record<Category, boolean>;
  confidence: boolean;
  mirrored: boolean;
}) {
  const { frame_width: width, frame_height: height } = observation;
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden data-testid="overlay">
      {CATEGORIES.filter((category) => shown[category]).flatMap((category) =>
        observation[category].map((found, index) => {
          const place = placeBox(found.bbox, width, height, mirrored);
          return (
            <div
              key={`${category} ${index}`}
              data-category={category}
              className="absolute rounded-sm border-2"
              style={{
                left: `${place.left}%`,
                top: `${place.top}%`,
                width: `${place.width}%`,
                height: `${place.height}%`,
                borderColor: COLOURS[category],
              }}
            >
              <span
                className={`absolute left-[-2px] whitespace-nowrap px-1.5 text-xs font-medium leading-5 text-[#0b0f0e] ${
                  place.top < 6 ? "top-0 rounded-br-sm" : "-top-5 rounded-t-sm"
                }`}
                style={{ background: COLOURS[category] }}
              >
                {found.label}
                {confidence && ` ${Math.round(found.confidence * 100)}%`}
              </span>
            </div>
          );
        }),
      )}
    </div>
  );
}
