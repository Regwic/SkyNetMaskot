import {copyFile, mkdir} from 'node:fs/promises';

export const routerOcrAssets = {
  'tesseract.esm.min.js': 'node_modules/tesseract.js/dist/tesseract.esm.min.js',
  'worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
  'tesseract-license.txt': 'node_modules/tesseract.js/LICENSE.md',
  'tesseract-core-license.txt': 'node_modules/tesseract.js-core/LICENSE'
};

export async function copyRouterOcrAssets(output) {
  const directory = output + '/router-ocr';
  await mkdir(directory, {recursive: true});
  await Promise.all(Object.entries(routerOcrAssets).map(([name, source]) => copyFile(source, directory + '/' + name)));
}
