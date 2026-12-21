import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
export default function Select(props: ComponentProps<"select">) {
  return (
    <span className="crmSelect">
      <select {...props} />
      <ChevronDown size={16} aria-hidden="true" />
    </span>
  );
}
