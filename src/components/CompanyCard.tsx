"use client";

import { memo } from "react";
import type { Company, Status } from "@/lib/types";
import { CAREER, STATUS_LABEL, markerColor, safeUrl } from "@/lib/ui";

export type CardAction = Status | "check" | "note" | "locate" | "site";

interface Props {
  company: Company;
  focused: boolean;
  /** Siteye tıklanıp incelendi yapıldı; listede soluk gösterilir. */
  visited?: boolean;
  checking: boolean;
  onAction: (action: CardAction, company: Company) => void;
  onVisit: (company: Company) => void;
}

function CompanyCard({ company: c, focused, visited, checking, onAction, onVisit }: Props) {
  const site = safeUrl(c.website);
  const career = safeUrl(c.career_url);
  const maps =
    safeUrl(c.maps_url) ??
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.name)}${c.lat != null ? `%20${c.lat},${c.lon}` : ""}`;
  const careerState = checking ? CAREER.checking : (CAREER[c.career_status] ?? CAREER.unknown);
  const showInfo = !checking && c.career_info && !careerState.label.includes(c.career_info);

  const btn = (action: CardAction, text: string) => (
    <button type="button" onClick={() => onAction(action, c)} disabled={action === "check" && checking}>
      {text}
    </button>
  );

  return (
    <article className={`card${focused ? " focus" : ""}${visited ? " visited" : ""}`} id={`card-${c.id}`}>
      <h3 onClick={() => onAction("locate", c)}>
        <span className="dot" style={{ background: markerColor(c) }} />
        {c.name}
        {c.status !== "new" && <span className="badge">{STATUS_LABEL[c.status]}</span>}
      </h3>
      <div className="meta">{[c.category, c.address].filter(Boolean).join(" · ")}</div>
      <div className="career">
        {careerState.label}
        {showInfo && <span className="meta"> — {c.career_info}</span>}
      </div>
      {c.note && <div className="note">📝 {c.note}</div>}
      <div className="actions">
        {career && (
          <a className="go" href={career} target="_blank" rel="noopener noreferrer" onClick={() => onVisit(c)}>
            💼 Kariyer ↗
          </a>
        )}
        {site && (
          <a className={career ? "" : "go"} href={site} target="_blank" rel="noopener noreferrer" onClick={() => onVisit(c)}>
            🌐 Site ↗
          </a>
        )}
        {!site && (
          <a
            className="go"
            href={`https://www.google.com/search?q=${encodeURIComponent(`${c.name} İstanbul`)}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Web sitesini bulmak için Google'da ara"
          >
            🔎 Google'da ara
          </a>
        )}
        {!site && btn("site", "➕ Site ekle")}
        <a href={maps} target="_blank" rel="noopener noreferrer" title="Google Haritalar'da aç">
          📍
        </a>
        {c.status === "new" ? (
          <>
            {btn("applied", "✅ Başvurdum")}
            {btn("hidden", "🙈 Gizle")}
            {btn("reviewed", "👀 İncelendi")}
          </>
        ) : (
          <>
            {btn("new", "↺ Yeni'ye al")}
            {c.status !== "applied" && btn("applied", "✅ Başvurdum")}
            {c.status !== "hidden" && btn("hidden", "🙈 Gizle")}
          </>
        )}
        {site && btn("check", checking ? "⏳" : "🔄 Kontrol")}
        {btn("note", "📝")}
      </div>
    </article>
  );
}

export default memo(CompanyCard);
