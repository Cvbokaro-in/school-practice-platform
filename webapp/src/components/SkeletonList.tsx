/** Grey placeholder rows in the shape of the list that is coming. */
export default function SkeletonList({ rows = 3, height = 72, label = "Loading" }: { rows?: number; height?: number; label?: string }) {
  return (
    <div className="stack" role="status" aria-label={label} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height }} />
      ))}
    </div>
  );
}
