import type { PickupLocation } from "@ecom/sdk/types";
import { pickupLines } from "@/lib/account";

export function PickupLocationText({ location }: { location: PickupLocation }) {
  return (
    <div className="flex flex-col gap-2 wrap-anywhere">
      <p className="font-semibold">{location.name}</p>
      <address className="flex flex-col not-italic">
        {pickupLines(location).map((line, i) => (
          <span key={i}>{line}</span>
        ))}
        {location.phone && <span>{location.phone}</span>}
      </address>
      {location.pickup_instructions && <p className="text-label whitespace-pre-line text-muted">{location.pickup_instructions}</p>}
    </div>
  );
}
