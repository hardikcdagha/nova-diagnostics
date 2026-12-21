import Image from "next/image";
import { nova, company } from "./tenant";
export default function Brand() {
  if (!nova) return <strong>{company}</strong>;
  return (
    <div className="nova-brand">
      <svg
        width="0"
        height="0"
        style={{ position: "absolute" }}
        aria-hidden="true"
      >
        <defs>
          <filter id="nova-ink" colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  -2 -2 -2 5.78 0"
            />
          </filter>
        </defs>
      </svg>
      <Image
        src="/images/nova-logo-cropped.webp"
        alt="Nova Diagnostics"
        width={800}
        height={353}
        preload
        unoptimized
      />
    </div>
  );
}
