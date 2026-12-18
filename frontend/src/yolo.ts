export const YOLOX_INPUT_SIZE = 416;

export type ObjectDetection = {
  classId: number;
  label: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export const COCO_CLASSES = [
  "person",
  "bicycle",
  "car",
  "motorcycle",
  "airplane",
  "bus",
  "train",
  "truck",
  "boat",
  "traffic light",
  "fire hydrant",
  "stop sign",
  "parking meter",
  "bench",
  "bird",
  "cat",
  "dog",
  "horse",
  "sheep",
  "cow",
  "elephant",
  "bear",
  "zebra",
  "giraffe",
  "backpack",
  "umbrella",
  "handbag",
  "tie",
  "suitcase",
  "frisbee",
  "skis",
  "snowboard",
  "sports ball",
  "kite",
  "baseball bat",
  "baseball glove",
  "skateboard",
  "surfboard",
  "tennis racket",
  "bottle",
  "wine glass",
  "cup",
  "fork",
  "knife",
  "spoon",
  "bowl",
  "banana",
  "apple",
  "sandwich",
  "orange",
  "broccoli",
  "carrot",
  "hot dog",
  "pizza",
  "donut",
  "cake",
  "chair",
  "couch",
  "potted plant",
  "bed",
  "dining table",
  "toilet",
  "tv",
  "laptop",
  "mouse",
  "remote",
  "keyboard",
  "cell phone",
  "microwave",
  "oven",
  "toaster",
  "sink",
  "refrigerator",
  "book",
  "clock",
  "vase",
  "scissors",
  "teddy bear",
  "hair drier",
  "toothbrush",
] as const;

export function prepareYOLOXInput(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): { data: Float32Array; scale: number } {
  const scale = Math.min(
    YOLOX_INPUT_SIZE / sourceWidth,
    YOLOX_INPUT_SIZE / sourceHeight,
  );
  const width = Math.floor(sourceWidth * scale);
  const height = Math.floor(sourceHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = YOLOX_INPUT_SIZE;
  canvas.height = YOLOX_INPUT_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Could not prepare the image for YOLO.");
  context.fillStyle = "rgb(114, 114, 114)";
  context.fillRect(0, 0, YOLOX_INPUT_SIZE, YOLOX_INPUT_SIZE);
  context.drawImage(source, 0, 0, width, height);

  const pixels = context.getImageData(
    0,
    0,
    YOLOX_INPUT_SIZE,
    YOLOX_INPUT_SIZE,
  ).data;
  const planeSize = YOLOX_INPUT_SIZE * YOLOX_INPUT_SIZE;
  const data = new Float32Array(planeSize * 3);
  for (let pixel = 0; pixel < planeSize; pixel++) {
    const rgba = pixel * 4;
    data[pixel] = pixels[rgba + 2];
    data[planeSize + pixel] = pixels[rgba + 1];
    data[planeSize * 2 + pixel] = pixels[rgba];
  }
  return { data, scale };
}

function intersectionOverUnion(
  first: ObjectDetection,
  second: ObjectDetection,
): number {
  const left = Math.max(first.x, second.x);
  const top = Math.max(first.y, second.y);
  const right = Math.min(first.x + first.width, second.x + second.width);
  const bottom = Math.min(first.y + first.height, second.y + second.height);
  const intersection =
    Math.max(0, right - left) * Math.max(0, bottom - top);
  const union =
    first.width * first.height +
    second.width * second.height -
    intersection;
  return union > 0 ? intersection / union : 0;
}

export function decodeYOLOXOutput(
  output: Float32Array,
  sourceWidth: number,
  sourceHeight: number,
  scale: number,
  confidenceThreshold: number,
): ObjectDetection[] {
  const inputSize = YOLOX_INPUT_SIZE;
  const strides = [8, 16, 32];
  const classCount = COCO_CLASSES.length;
  const rowSize = classCount + 5;
  const expectedRows = strides.reduce(
    (total, stride) => total + (inputSize / stride) ** 2,
    0,
  );
  if (output.length !== expectedRows * rowSize) {
    throw new Error("YOLO returned an unexpected output shape.");
  }

  const candidates: ObjectDetection[] = [];
  let row = 0;
  for (const stride of strides) {
    const gridSize = inputSize / stride;
    for (let gridY = 0; gridY < gridSize; gridY++) {
      for (let gridX = 0; gridX < gridSize; gridX++, row++) {
        const offset = row * rowSize;
        const objectness = output[offset + 4];
        let classId = 0;
        let classScore = 0;
        for (let id = 0; id < classCount; id++) {
          const score = output[offset + 5 + id];
          if (score > classScore) {
            classId = id;
            classScore = score;
          }
        }
        const confidence = objectness * classScore;
        if (confidence < confidenceThreshold) continue;

        const centerX = (output[offset] + gridX) * stride;
        const centerY = (output[offset + 1] + gridY) * stride;
        const boxWidth = Math.exp(output[offset + 2]) * stride;
        const boxHeight = Math.exp(output[offset + 3]) * stride;
        const left = Math.max(0, (centerX - boxWidth / 2) / scale);
        const top = Math.max(0, (centerY - boxHeight / 2) / scale);
        const right = Math.min(
          sourceWidth,
          (centerX + boxWidth / 2) / scale,
        );
        const bottom = Math.min(
          sourceHeight,
          (centerY + boxHeight / 2) / scale,
        );

        if (right <= left || bottom <= top) continue;
        candidates.push({
          classId,
          label: COCO_CLASSES[classId],
          confidence,
          x: left,
          y: top,
          width: right - left,
          height: bottom - top,
        });
      }
    }
  }

  candidates.sort((first, second) => second.confidence - first.confidence);
  const detections: ObjectDetection[] = [];
  for (const candidate of candidates) {
    const overlaps = detections.some(
      (kept) =>
        kept.classId === candidate.classId &&
        intersectionOverUnion(kept, candidate) > 0.45,
    );
    if (!overlaps) detections.push(candidate);
    if (detections.length >= 100) break;
  }
  return detections;
}
