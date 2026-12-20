import { VisitSelection } from "@/components/VisitSelection";
import { PublicFrame } from "@/components/layout/PublicFrame";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <VisitSelection><PublicFrame>{children}</PublicFrame></VisitSelection>;
}
