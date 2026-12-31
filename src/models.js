/* --------------------------------------------------------------------------
 * img-cls-lab 模型注册表 · 模型动物园
 * 四个模型完成同一个任务：224×224 ImageNet 图像 → 1000 类概率；架构与运行时不同。
 * 界面只关心 kind（tfjs / ort），推理细节在 classifier.js 里按 kind 分派。
 * -------------------------------------------------------------------------- */

export const CLS_MODELS = [
  {
    id: 'mobilenetv2',
    kind: 'tfjs',
    name: 'MobileNetV2',
    params: '3.5M',
    acc: '71.8',
    size: '14 MB',
    engine: 'TensorFlow.js · WebGL',
    // GraphModel 里取三层中间特征图的张量名（NHWC）
    fmNodes: [
      'module_apply_default/MobilenetV2/Conv/Relu6',
      'module_apply_default/MobilenetV2/expanded_conv_5/project/BatchNorm/FusedBatchNorm/Mul',
      'module_apply_default/MobilenetV2/Conv_1/Relu6',
    ],
    fmShapes: ['112 × 112 × 32', '28 × 28 × 32', '7 × 7 × 1280'],
    chipKey: 'model.chipMv2',
    tagKey: 'model.tagMv2',
    descKey: 'model.descMv2',
  },
  {
    id: 'mobilenetv3',
    kind: 'ort',
    name: 'MobileNetV3-Large',
    params: '5.5M',
    acc: '75.3',
    size: '21.9 MB',
    engine: 'ONNX Runtime Web · wasm (fp32)',
    url: 'model/mobilenetv3-large.onnx',
    fmShapes: ['112 × 112 × 16', '28 × 28 × 40', '7 × 7 × 960'],
    chipKey: 'model.chipMv3',
    tagKey: 'model.tagMv3',
    descKey: 'model.descMv3',
  },
  {
    id: 'efficientnet',
    kind: 'ort',
    name: 'EfficientNet-B0',
    params: '5.3M',
    acc: '77.7',
    size: '21.1 MB',
    engine: 'ONNX Runtime Web · wasm (fp32)',
    url: 'model/efficientnet-b0.onnx',
    fmShapes: ['112 × 112 × 16', '28 × 28 × 40', '7 × 7 × 320'],
    chipKey: 'model.chipEff',
    tagKey: 'model.tagEff',
    descKey: 'model.descEff',
  },
  {
    id: 'resnet50',
    kind: 'ort',
    name: 'ResNet50',
    params: '25.6M',
    acc: '80.9',
    size: '25.7 MB',
    engine: 'ONNX Runtime Web · wasm (int8)',
    url: 'model/resnet50.onnx',
    fmShapes: ['56 × 56 × 256', '14 × 14 × 1024', '7 × 7 × 2048'],
    chipKey: 'model.chipR50',
    tagKey: 'model.tagR50',
    descKey: 'model.descR50',
  },
];

export const DEFAULT_CLS_MODEL_ID = CLS_MODELS[0].id;

export function getClsModel(id) {
  return CLS_MODELS.find((m) => m.id === id) || CLS_MODELS[0];
}
