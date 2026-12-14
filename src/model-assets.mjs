export const models = [
  { id: 'Xenova/all-MiniLM-L6-v2', rev: '751bff37182d3f1213fa05d7196b954e230abad9', dir: 'minilm-751bff3', sizes: [650,366,711661], chunks: [22972370] },
  { id: 'distilbert/distilbert-base-cased-distilled-squad', rev:'564e9b582944a57a3e586bbb98fd6f0a4118db7f', dir: 'qa-distilbert-int8-v1', sizes: [473,49,435797], chunks: [23000000,23000000,19440042] },
];
export const files = ['config.json','tokenizer_config.json','tokenizer.json','onnx/model_quantized.onnx'];
export const modelUrl = (model, file) => `https://huggingface.co/${model.id}/resolve/${model.rev}/${file}`;
