import mongoose from "mongoose";
import Violation from "./models/Violation.js";

/** Storage abstraction: MongoDB when reachable, honest in-memory fallback otherwise.
 *  The fallback exists so the dashboard/AI pipeline can be tested on a machine
 *  without MongoDB; /api/health always reports which mode is active. */

const normalize = (doc = {}) => ({
  _id: String(doc._id ?? doc.id ?? ""),
  vehicleType: doc.vehicleType ?? "car",
  vehicleNumber: doc.vehicleNumber ?? null,
  violationType: doc.violationType ?? "RED_LIGHT_JUMPING",
  timestamp: doc.timestamp ? new Date(doc.timestamp).toISOString() : new Date().toISOString(),
  evidenceImage: doc.evidenceImage ?? null,
  confidence: doc.confidence ?? null,
  signalState: doc.signalState ?? "RED",
  cameraSource: doc.cameraSource ?? "webcam",
  status: doc.status ?? "PENDING",
  bbox: doc.bbox ?? null,
  trackId: doc.trackId ?? null,
});

const matches = (v, { search = "", type = "", status = "" }) => {
  if (type && v.violationType !== type) return false;
  if (status && v.status !== status) return false;
  if (search) {
    const s = search.toLowerCase();
    const hay = `${v.vehicleNumber ?? ""} ${v.vehicleType} ${v.violationType}`.toLowerCase();
    if (!hay.includes(s)) return false;
  }
  return true;
};

function aggregate(records) {
  const today = new Date().toDateString();
  const byHour = Array(24).fill(0);
  const byType = {};
  for (const v of records) {
    byHour[new Date(v.timestamp).getHours()]++;
    byType[v.violationType] = (byType[v.violationType] || 0) + 1;
  }
  return {
    totalViolations: records.length,
    violationsToday: records.filter((v) => new Date(v.timestamp).toDateString() === today).length,
    byHour: byHour.map((count, hour) => ({ hour: `${String(hour).padStart(2, "0")}:00`, count })),
    byType: Object.entries(byType).map(([type, count]) => ({ type, count })),
    peakHour: byHour.reduce((best, c, h) => (c > byHour[best] ? h : best), 0),
  };
}

class MemoryStore {
  mode = "memory";
  records = [];
  seq = 1;
  async create(data) {
    const rec = normalize({ ...data, _id: `mem-${Date.now()}-${this.seq++}` });
    this.records.unshift(rec);
    return rec;
  }
  async list(filters) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const all = this.records.filter((v) => matches(v, filters));
    return { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit };
  }
  async getById(id) { return this.records.find((v) => v._id === id) || null; }
  async updateStatus(id, status) {
    const rec = await this.getById(id);
    if (rec) rec.status = status;
    return rec;
  }
  async remove(id) {
    const i = this.records.findIndex((v) => v._id === id);
    if (i >= 0) this.records.splice(i, 1);
    return i >= 0;
  }
  async stats() { return aggregate(this.records); }
  async analytics(days = 7) { return buildAnalytics(this.records, days); }
}

class MongoStore {
  mode = "mongo";
  async create(data) { return normalize(await Violation.create(data)); }
  async list(filters) {
    const page = Math.max(1, Number(filters.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
    const query = {};
    if (filters.type) query.violationType = filters.type;
    if (filters.status) query.status = filters.status;
    if (filters.search) query.vehicleNumber = { $regex: filters.search, $options: "i" };
    const [docs, total] = await Promise.all([
      Violation.find(query).sort({ timestamp: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      Violation.countDocuments(query),
    ]);
    const items = docs.map(normalize);
    // Search also matches vehicleType when the plate regex finds nothing.
    const filtered = filters.search
      ? items.filter((v) => matches(v, filters))
      : items;
    return { items: filtered, total: filters.search ? filtered.length : total, page, limit };
  }
  async getById(id) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Violation.findById(id).lean();
    return doc ? normalize(doc) : null;
  }
  async updateStatus(id, status) {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await Violation.findByIdAndUpdate(id, { status }, { new: true }).lean();
    return doc ? normalize(doc) : null;
  }
  async remove(id) {
    if (!mongoose.isValidObjectId(id)) return false;
    return (await Violation.findByIdAndDelete(id)) !== null;
  }
  async stats() {
    const docs = await Violation.find({}, "timestamp violationType").lean();
    return aggregate(docs.map(normalize));
  }
  async analytics(days = 7) {
    const docs = await Violation.find({}).sort({ timestamp: 1 }).lean();
    return buildAnalytics(docs.map(normalize), days);
  }
}

function buildAnalytics(records, days) {
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
    const next = new Date(d); next.setDate(next.getDate() + 1);
    daily.push({
      date: d.toISOString().slice(0, 10),
      violations: records.filter((v) => new Date(v.timestamp) >= d && new Date(v.timestamp) < next).length,
    });
  }
  const agg = aggregate(records);
  return { daily, byHour: agg.byHour, byType: agg.byType, peakHour: agg.peakHour };
}

export async function createStore(mongoUri, useMongo = false) {
  if (!useMongo) {
    console.log("[store] MongoDB disabled (default) — using in-memory store. Set USE_MONGODB=true in .env to enable MongoDB.");
    return new MemoryStore();
  }
  try {
    await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 4000 });
    console.log(`[store] MongoDB connected (${mongoose.connection.name})`);
    return new MongoStore();
  } catch (err) {
    console.warn(`[store] MongoDB unavailable (${err.message}) — using IN-MEMORY store. Data will not persist across restarts.`);
    return new MemoryStore();
  }
}
