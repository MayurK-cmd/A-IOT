import mongoose from "mongoose";

export const VIOLATION_TYPES = ["RED_LIGHT_JUMPING", "STOP_LINE_CROSSING"];
export const VIOLATION_STATUSES = ["PENDING", "VERIFIED", "DISMISSED"];

const violationSchema = new mongoose.Schema(
  {
    vehicleType: { type: String, required: true, trim: true },
    // Nullable by design: OCR may fail / no engine installed.
    vehicleNumber: { type: String, default: null, trim: true, uppercase: true },
    violationType: { type: String, enum: VIOLATION_TYPES, default: "RED_LIGHT_JUMPING" },
    timestamp: { type: Date, default: Date.now },
    evidenceImage: { type: String, default: null },
    confidence: { type: Number, default: null, min: 0, max: 1 },
    signalState: { type: String, enum: ["RED", "GREEN"], default: "RED" },
    cameraSource: { type: String, default: "webcam" },
    status: { type: String, enum: VIOLATION_STATUSES, default: "PENDING" },
    bbox: { type: Object, default: null },
    trackId: { type: String, default: null },
  },
  { timestamps: true }
);

violationSchema.index({ timestamp: -1 });
violationSchema.index({ vehicleNumber: 1 });

export default mongoose.models.Violation || mongoose.model("Violation", violationSchema);
