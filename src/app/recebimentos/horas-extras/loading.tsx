import { PageSkeleton } from "@/components/product/page-skeleton";

export default function Loading() {
  return <PageSkeleton kpis={3} panels={["chart", "rows"]} />;
}
