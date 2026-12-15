export const models = [
  { id: 'Xenova/bge-small-en-v1.5', rev: 'ea104dacec62c0de699686887e3f920caeb4f3e3', dir: 'bge-ea104da', sizes: [683,366,711396], chunks: [23000000,11014426] },
  { id: 'onnx-community/roberta-base-squad2-ONNX', rev:'6d1aeed784b6386659454d3be72de76fad8b73db', dir: 'roberta-6d1aeed', sizes: [817,1302,3558642], chunks: [23000000,23000000,23000000,23000000,23000000,10257626] },
];
export const files = ['config.json','tokenizer_config.json','tokenizer.json','onnx/model_quantized.onnx'];
export const modelUrl = (model, file) => `https://huggingface.co/${model.id}/resolve/${model.rev}/${file}`;
