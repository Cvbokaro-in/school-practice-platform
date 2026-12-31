"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import Icon, { type IconName } from "@/components/Icon";
import OfferFrame from "@/components/OfferFrame";
import GlareHover from "@/components/reactbits/GlareHover/GlareHover";
import type { DoodleName } from "@/components/CardDoodle";

const CardDoodle = dynamic(() => import("@/components/CardDoodle"), { ssr: false });

export type Offering = { href: string; label: string; note: string; icon: IconName; doodle: DoodleName };

/* One row of linked boxes. Each box is a ReactBits Glare Hover card. */
export default function OfferGrid({ items, two, three }: { items: Offering[]; two?: boolean; three?: boolean }) {
  return (
    <div className={`sd-offers${two ? " two" : three ? " three" : ""}`}>
      {items.map((o) => (
        <OfferFrame key={o.label}>
          <GlareHover
            className="rb-box"
            width="100%"
            height="100%"
            background="transparent"
            borderColor="transparent"
            borderRadius="12px"
            glareColor="var(--glare-color)"
            glareOpacity={0.14}
            glareSize={24}
          >
            <Link
              href={o.href}
              className={`offer tinted a-blue has-doodle`}
              style={{ width: "100%", height: "100%" }}
            >
              <CardDoodle name={o.doodle} />
              <span className="offer-ico">
                <Icon name={o.icon} />
              </span>
              <span>
                <strong>{o.label}</strong>
                <small>{o.note}</small>
              </span>
              <span className="chev">
                <Icon name="chevron" size={18} />
              </span>
            </Link>
          </GlareHover>
        </OfferFrame>
      ))}
    </div>
  );
}
