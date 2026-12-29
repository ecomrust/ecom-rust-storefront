import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div aria-busy="true" className="grid gap-8 md:grid-cols-2">
      <Skeleton className="aspect-square" />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-11 w-48" />
      </div>
    </div>
  );
}
