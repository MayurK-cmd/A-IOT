/** Client-side vehicle tracker + stop-line crossing detection.
 *  Mirrors ai-service/tracker.py. A violation requires ALL of:
 *   1. a tracked vehicle crossing the virtual stop line (previous centre
 *      above the line, current centre at/below it, moving down-frame),
 *   2. signal RED at the crossing moment,
 *   3. that track has not already been reported (dedupe). */

function iou(a, b) {
  const ax2 = a.x + a.width, ay2 = a.y + a.height;
  const bx2 = b.x + b.width, by2 = b.y + b.height;
  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

export class VehicleTracker {
  constructor() {
    this.tracks = new Map(); // id -> {bbox,label,confidence,prevCy,cy,lastSeen,violated}
    this.nextId = 1;
  }

  /** detections: [{label,confidence,bbox}] in video pixel coords.
   *  Returns { tracked, crossings:[{trackId,...,isViolation}] } */
  update(detections, stopLineY, signalState, now = Date.now()) {
    const unmatched = new Set(this.tracks.keys());
    const crossings = [];
    const tracked = [];

    for (const det of detections) {
      const cy = det.bbox.y + det.bbox.height / 2;
      let bestId = null, bestScore = 0.2;
      for (const id of unmatched) {
        const score = iou(det.bbox, this.tracks.get(id).bbox);
        if (score > bestScore) { bestScore = score; bestId = id; }
      }
      if (bestId === null) {
        // Fast vehicle: IoU may collapse between sampled frames — fall back to
        // nearest-centroid matching within a generous radius.
        let bestDist = 180;
        for (const id of unmatched) {
          const t = this.tracks.get(id);
          const dx = t.bbox.x + t.bbox.width / 2 - (det.bbox.x + det.bbox.width / 2);
          const dy = t.bbox.y + t.bbox.height / 2 - cy;
          const dist = Math.hypot(dx, dy);
          if (dist < bestDist) { bestDist = dist; bestId = id; }
        }
      }
      if (bestId === null) {
        const id = this.nextId++;
        this.tracks.set(id, { bbox: det.bbox, label: det.label, confidence: det.confidence, prevCy: cy, cy, lastSeen: now, violated: false });
        tracked.push({ trackId: id, ...det });
        continue;
      }
      unmatched.delete(bestId);
      const track = this.tracks.get(bestId);
      const crossed = track.cy < stopLineY && cy >= stopLineY; // track.cy = last frame's centre
      if (crossed) {
        const isViolation = String(signalState).toUpperCase() === "RED" && !track.violated;
        if (isViolation) track.violated = true;
        crossings.push({ trackId: bestId, label: det.label, confidence: det.confidence, bbox: det.bbox, isViolation });
      }
      track.bbox = det.bbox; track.label = det.label; track.confidence = det.confidence;
      track.prevCy = cy; track.cy = cy; track.lastSeen = now;
      tracked.push({ trackId: bestId, ...det });
    }

    for (const [id, t] of this.tracks) if (now - t.lastSeen > 3000) this.tracks.delete(id);
    return { tracked, crossings };
  }

  reset() { this.tracks.clear(); this.nextId = 1; }
}

export function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}
