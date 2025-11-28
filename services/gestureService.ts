import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";
import { Direction, GestureResult } from "../types";

// Singleton to manage the heavy ML model
class GestureService {
  private handLandmarker: HandLandmarker | null = null;
  private lastProcessedTime = -1;
  private runningMode: "IMAGE" | "VIDEO" = "VIDEO";
  
  // Minimum vector length required to register a direction (normalized 0-1)
  private readonly MIN_MOVEMENT_THRESHOLD = 0.05;

  public async initialize(): Promise<void> {
    if (this.handLandmarker) return;

    try {
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.0/wasm"
      );
      
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
          delegate: "GPU"
        },
        runningMode: this.runningMode,
        numHands: 1
      });
      console.log("HandLandmarker loaded successfully");
    } catch (error) {
      console.error("Error loading HandLandmarker:", error);
      throw error;
    }
  }

  public detect(video: HTMLVideoElement): GestureResult {
    if (!this.handLandmarker) return { direction: null, confidence: 0 };

    const startTimeMs = performance.now();
    if (this.lastProcessedTime >= startTimeMs) {
      return { direction: null, confidence: 0 };
    }
    this.lastProcessedTime = startTimeMs;

    const results = this.handLandmarker.detectForVideo(video, startTimeMs);

    if (results.landmarks && results.landmarks.length > 0) {
      const landmarks = results.landmarks[0];
      
      // Index Finger Landmarks:
      // 5: Index Finger MCP (Base joint)
      // 8: Index Finger Tip
      const mcp = landmarks[5];
      const tip = landmarks[8];

      // Calculate vector from MCP to Tip
      const dx = tip.x - mcp.x;
      const dy = tip.y - mcp.y;
      
      const absDx = Math.abs(dx);
      const absDy = Math.abs(dy);
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Filter out noise if the finger isn't clearly pointing
      if (distance < this.MIN_MOVEMENT_THRESHOLD) {
         return { direction: null, confidence: 0, landmarks };
      }

      let direction: Direction | null = null;
      let confidence = 0;

      // Determine dominant axis
      if (absDx > absDy) {
        // Horizontal Movement
        // HandLandmarker coords are normalized [0,1].
        // 0 is left, 1 is right.
        // If we mirror the video on the UI (transform: scaleX(-1)), 
        // the user's "Right" (screen right) corresponds to x decreasing if the source wasn't mirrored.
        // But MediaPipe sees the raw frame.
        // Simple logic: dx > 0 means x increased (moved right in the frame).
        // If we display mirrored, x increasing means moving LEFT on screen.
        // However, usually we want physical mapping. Point right -> go right.
        // If I point my physical right hand right, the camera sees it point "Left" (if facing camera).
        // Let's rely on standard "Selfie" logic:
        // Tip.x < MCP.x => Pointing Left (in image) => Direction.RIGHT (Mirror effect)
        direction = dx < 0 ? Direction.RIGHT : Direction.LEFT;
        confidence = absDx;
      } else {
        // Vertical Movement
        // 0 is top, 1 is bottom.
        // dy < 0 => Tip is above MCP => UP
        direction = dy < 0 ? Direction.UP : Direction.DOWN;
        confidence = absDy;
      }

      return { direction, confidence, landmarks };
    }

    return { direction: null, confidence: 0 };
  }
}

export const gestureService = new GestureService();