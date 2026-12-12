import type { DrinkOut, HistoryEntry } from "../api/types";

interface RecentHistoryProps {
  entries: HistoryEntry[];
  drinks: DrinkOut[];
  nowEpochS: number;
}

function relativeTime(epochSeconds: number, nowEpochS: number): string {
  const seconds = Math.max(0, nowEpochS - epochSeconds);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} d ago`;
}

export function RecentHistory({ entries, drinks, nowEpochS }: RecentHistoryProps) {
  return (
    <section className="recent-block">
      <h2 className="section">Recently poured</h2>
      <div className="recent">
        {entries.length === 0 ? (
          <div className="empty">Nothing poured yet — pick something above.</div>
        ) : (
          entries.map((e, index) => {
            const found = drinks.find((d) => d.key === e.name);
            const amount =
              e.delivered_ml !== null
                ? `${e.delivered_ml.toFixed(0)} ml`
                : `${e.elapsed_s.toFixed(0)} s`;
            const peak = e.peak_bar !== null ? ` · ${e.peak_bar.toFixed(1)} bar` : "";
            const outcome = e.state === "done" ? "" : ` · ${e.state}`;
            const className =
              "hist" +
              (e.state === "error" ? " bad" : "") +
              (index === 0 ? " newest" : "");

            return (
              <div key={e.id} className={className}>
                <span className="n">{found ? found.name : e.name}</span>
                <span className="d">
                  {amount}
                  {peak}
                  {outcome} · {relativeTime(e.finished_at, nowEpochS)}
                </span>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
