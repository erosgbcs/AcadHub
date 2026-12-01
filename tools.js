// ============================================================
// SUBJECT LIBRARY (local IndexedDB storage)
// ============================================================
const SUBJECT_LIBRARY_DB = 'acadhub_subject_library';
const SUBJECT_LIBRARY_STORE = 'resources';
let subjectLibraryDbPromise = null;
let subjectLibraryImageUrls = [];

function openSubjectLibraryDb() {
  if (!window.indexedDB) {
    return Promise.reject(new Error('This browser does not support local library storage.'));
  }
  if (!subjectLibraryDbPromise) {
    subjectLibraryDbPromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(SUBJECT_LIBRARY_DB, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SUBJECT_LIBRARY_STORE)) {
          db.createObjectStore(SUBJECT_LIBRARY_STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Could not open the subject library.'));
      request.onblocked = () => reject(new Error('The subject library is busy in another tab. Close it and try again.'));
    });
    subjectLibraryDbPromise.catch(() => {
      subjectLibraryDbPromise = null;
    });
  }
  return subjectLibraryDbPromise;
}

async function subjectLibraryRequest(mode, method, value) {
  const db = await openSubjectLibraryDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SUBJECT_LIBRARY_STORE, mode);
    const store = transaction.objectStore(SUBJECT_LIBRARY_STORE);
    let request;
    try {
      request = method === 'put' ? store.put(value)
        : method === 'get' ? store.get(value)
        : method === 'delete' ? store.delete(value)
        : store.getAll();
    } catch (error) {
      reject(error);
      return;
    }

    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error || new Error('The subject library request failed.'));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error('The subject library could not be updated.'));
    transaction.onabort = () => reject(transaction.error || new Error('The subject library update was cancelled.'));
  });
}

async function saveLibraryResource(event) {
  event.preventDefault();
  const subject = document.getElementById('librarySubjectInput').value.trim();
  const title = document.getElementById('libraryTitleInput').value.trim();
  const text = document.getElementById('libraryTextInput').value.trim();
  const file = document.getElementById('libraryFileInput').files[0] || null;
  if (!text && !file) {
    showNotification('Add some text or choose a file to save.', 'warning');
    return;
  }
  if (file && file.size > 25 * 1024 * 1024) {
    showNotification('Library files must be 25 MB or smaller.', 'warning');
    return;
  }

  const record = {
    id: generateId(),
    subject,
    title,
    text,
    fileName: file ? file.name : '',
    mimeType: file ? file.type : '',
    type: file ? (file.type.startsWith('image/') ? 'image' : 'file') : 'text',
    blob: file,
    createdAt: Date.now(),
  };
  try {
    await subjectLibraryRequest('readwrite', 'put', record);
    document.getElementById('libraryResourceForm').reset();
    await renderSubjectLibrary();
    showNotification('Saved to your subject library.', 'success');
  } catch (error) {
    console.error('Subject library save failed:', error);
    showNotification(error.message || 'Could not save this item to the subject library.', 'error');
  }
}

function makeLibraryButton(label, icon, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = `<i class="${icon} mr-1"></i>${label}`;
  button.addEventListener('click', onClick);
  return button;
}

async function renderSubjectLibrary() {
  const list = document.getElementById('libraryResourceList');
  if (!list) return;
  subjectLibraryImageUrls.forEach(url => URL.revokeObjectURL(url));
  subjectLibraryImageUrls = [];
  list.replaceChildren();

  try {
    const records = await subjectLibraryRequest('readonly', 'getAll');
    const query = (document.getElementById('librarySearchInput')?.value || '').trim().toLowerCase();
    const filtered = records
      .filter(record => [record.subject, record.title, record.text, record.fileName]
        .some(value => String(value || '').toLowerCase().includes(query)))
      .sort((a, b) => b.createdAt - a.createdAt);

    if (!filtered.length) {
      const empty = document.createElement('p');
      empty.className = 'text-xs opacity-60 text-center py-6';
      empty.textContent = records.length ? 'No saved material matches your search.' : 'Your subject library is empty. Add notes or upload a file above.';
      list.appendChild(empty);
      return;
    }

    for (const record of filtered) {
      const card = document.createElement('article');
      card.className = 'rounded-xl border border-white/10 bg-white/5 p-3 space-y-2';

      const heading = document.createElement('div');
      heading.className = 'flex items-start justify-between gap-3';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'min-w-0';
      const title = document.createElement('h3');
      title.className = 'text-sm font-semibold break-words';
      title.textContent = record.title;
      const subject = document.createElement('p');
      subject.className = 'text-[11px] text-indigo-300 mt-0.5';
      subject.textContent = record.subject;
      titleWrap.append(title, subject);

      const type = document.createElement('span');
      type.className = 'text-[10px] uppercase tracking-wide opacity-60 shrink-0';
      type.textContent = record.type;
      heading.append(titleWrap, type);
      card.appendChild(heading);

      if (record.text) {
        const preview = document.createElement('p');
        preview.className = 'text-xs opacity-75 whitespace-pre-wrap break-words';
        preview.textContent = record.text.length > 500 ? `${record.text.slice(0, 500)}…` : record.text;
        card.appendChild(preview);
      }

      if (record.blob && record.type === 'image' && record.mimeType.startsWith('image/')) {
        const image = document.createElement('img');
        const imageUrl = URL.createObjectURL(record.blob);
        subjectLibraryImageUrls.push(imageUrl);
        image.src = imageUrl;
        image.alt = record.fileName || record.title;
        image.className = 'max-h-56 max-w-full rounded-lg object-contain';
        card.appendChild(image);
      } else if (record.fileName) {
        const fileLabel = document.createElement('p');
        fileLabel.className = 'text-[11px] opacity-60 truncate';
        fileLabel.textContent = record.fileName;
        card.appendChild(fileLabel);
      }

      const actions = document.createElement('div');
      actions.className = 'flex flex-wrap gap-2';
      if (record.blob) {
        actions.appendChild(makeLibraryButton('Download', 'fa-solid fa-download', 'text-xs px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15', () => downloadLibraryResource(record.id)));
      }
      actions.appendChild(makeLibraryButton('Delete', 'fa-solid fa-trash', 'text-xs px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-300 hover:bg-rose-500/20', () => deleteLibraryResource(record.id)));
      card.appendChild(actions);
      list.appendChild(card);
    }
  } catch (error) {
    console.error('Subject library load failed:', error);
    const message = document.createElement('p');
    message.className = 'text-xs text-rose-400 text-center py-4';
    message.textContent = error.message || 'Could not load the subject library.';
    list.appendChild(message);
  }
}

async function downloadLibraryResource(id) {
  try {
    const record = await subjectLibraryRequest('readonly', 'get', id);
    if (!record?.blob) return;
    downloadBlob(record.blob, record.fileName || `${record.title}.bin`);
  } catch (error) {
    console.error('Subject library download failed:', error);
    showNotification(error.message || 'Could not download this library item.', 'error');
  }
}

async function deleteLibraryResource(id) {
  if (!window.confirm('Delete this item from your subject library?')) return;
  try {
    await subjectLibraryRequest('readwrite', 'delete', id);
    await renderSubjectLibrary();
    showNotification('Library item deleted.', 'success');
  } catch (error) {
    console.error('Subject library delete failed:', error);
    showNotification(error.message || 'Could not delete this library item.', 'error');
  }
}

// ============================================================
// BROWSER FILE CONVERTER
// ============================================================
const CONVERTER_ACCEPT = {
  imagesToPdf: { accept: '.png,.jpg,.jpeg,.webp', multiple: true },
  docxToPdf: { accept: '.docx', multiple: false },
  pdfToImages: { accept: '.pdf', multiple: false },
  pdfToDocx: { accept: '.pdf', multiple: false },
};

function updateConverterAccept() {
  const mode = document.getElementById('converterMode')?.value || 'imagesToPdf';
  const input = document.getElementById('converterInput');
  if (!input) return;
  const options = CONVERTER_ACCEPT[mode] || CONVERTER_ACCEPT.imagesToPdf;
  input.accept = options.accept;
  input.multiple = options.multiple;
  input.value = '';
  const status = document.getElementById('converterStatus');
  if (status) status.textContent = '';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function converterDependencies() {
  const jsPDF = window.jspdf?.jsPDF;
  const pdfjs = window.pdfjsLib;
  const JSZip = window.JSZip;
  if (!jsPDF || !pdfjs || !JSZip) {
    throw new Error('Converter libraries are unavailable. Check your connection and reload the page.');
  }
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  return { jsPDF, pdfjs, JSZip };
}

function imageToJpeg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (image.naturalWidth * image.naturalHeight > 32000000) {
        reject(new Error(`${file.name} is too large to convert safely.`));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext('2d');
      if (!context) {
        reject(new Error('Could not prepare the selected image.'));
        return;
      }
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.92), width: canvas.width, height: canvas.height });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not read ${file.name} as an image.`));
    };
    image.src = url;
  });
}

async function convertImagesToPdf(files, jsPDF) {
  let pdf;
  for (const file of files) {
    const image = await imageToJpeg(file);
    const orientation = image.width > image.height ? 'landscape' : 'portrait';
    if (!pdf) {
      pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
    } else {
      pdf.addPage('a4', orientation);
    }
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const scale = Math.min((pageWidth - margin * 2) / image.width, (pageHeight - margin * 2) / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    pdf.addImage(image.dataUrl, 'JPEG', (pageWidth - width) / 2, (pageHeight - height) / 2, width, height);
  }
  return pdf.output('blob');
}

async function readDocxText(file, JSZip) {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const documentXml = await zip.file('word/document.xml')?.async('text');
  if (!documentXml) throw new Error('This DOCX file does not contain a readable document body.');
  const xml = new DOMParser().parseFromString(documentXml, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('This DOCX file is malformed.');
  return Array.from(xml.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'p'))
    .map(paragraph => Array.from(paragraph.getElementsByTagNameNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', 't'))
      .map(node => node.textContent || '').join(''))
    .join('\n')
    .trim();
}

async function pdfDocument(file, pdfjs) {
  return pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
}

async function readPdfText(file, pdfjs) {
  const document = await pdfDocument(file, pdfjs);
  const pages = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map(item => item.str || '').join(' ').trim());
  }
  return pages.join('\n\n').trim();
}

function xmlEscape(value) {
  return String(value).replace(/[<>&"']/g, character => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  })[character]);
}

async function textToDocx(text, JSZip) {
  const zip = new JSZip();
  const paragraphs = (text || 'No readable text was found.')
    .split(/\r?\n/)
    .map(line => `<w:p><w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r></w:p>`)
    .join('');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.folder('_rels').file('.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.folder('word').file('document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

async function textToPdf(text, jsPDF) {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 14;
  const lineHeight = 5;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  let y = margin;
  pdf.setFontSize(10);
  for (const paragraph of (text || 'No readable text was found.').split(/\r?\n/)) {
    const wrapped = paragraph ? pdf.splitTextToSize(paragraph, pageWidth - margin * 2) : [''];
    for (const line of wrapped) {
      if (y > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      if (line) pdf.text(line, margin, y);
      y += lineHeight;
    }
  }
  return pdf.output('blob');
}

async function convertPdfToImages(file, pdfjs, JSZip) {
  const pdfDocumentProxy = await pdfDocument(file, pdfjs);
  const zip = new JSZip();
  const baseName = file.name.replace(/\.pdf$/i, '') || 'document';
  for (let pageNumber = 1; pageNumber <= pdfDocumentProxy.numPages; pageNumber++) {
    const page = await pdfDocumentProxy.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.5 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not render a PDF page.');
    await page.render({ canvasContext: context, viewport }).promise;
    const imageBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not encode a PDF page image.')), 'image/png');
    });
    zip.file(`${baseName}-page-${String(pageNumber).padStart(3, '0')}.png`, imageBlob);
  }
  return zip.generateAsync({ type: 'blob' });
}

async function convertSelectedFiles() {
  const mode = document.getElementById('converterMode').value;
  const input = document.getElementById('converterInput');
  const button = document.getElementById('convertButton');
  const status = document.getElementById('converterStatus');
  const files = Array.from(input.files || []);
  if (!files.length) {
    showNotification('Choose a file to convert first.', 'warning');
    return;
  }
  if (files.some(file => file.size > 30 * 1024 * 1024)) {
    showNotification('Converter files must be 30 MB or smaller.', 'warning');
    return;
  }

  button.disabled = true;
  status.textContent = 'Converting in your browser…';
  try {
    const { jsPDF, pdfjs, JSZip } = converterDependencies();
    let result;
    let filename;
    if (mode === 'imagesToPdf') {
      if (files.some(file => !/\.(png|jpe?g|webp)$/i.test(file.name))) throw new Error('Choose PNG, JPG, or WEBP images.');
      result = await convertImagesToPdf(files, jsPDF);
      filename = 'images.pdf';
    } else if (mode === 'docxToPdf') {
      if (!/\.docx$/i.test(files[0].name)) throw new Error('Choose a DOCX document.');
      const text = await readDocxText(files[0], JSZip);
      if (!text) throw new Error('No readable text was found in the DOCX file.');
      result = await textToPdf(text, jsPDF);
      filename = files[0].name.replace(/\.docx$/i, '.pdf');
    } else if (mode === 'pdfToImages') {
      if (!/\.pdf$/i.test(files[0].name)) throw new Error('Choose a PDF document.');
      result = await convertPdfToImages(files[0], pdfjs, JSZip);
      filename = files[0].name.replace(/\.pdf$/i, '') + '-images.zip';
    } else if (mode === 'pdfToDocx') {
      if (!/\.pdf$/i.test(files[0].name)) throw new Error('Choose a PDF document.');
      const text = await readPdfText(files[0], pdfjs);
      if (!text) throw new Error('No selectable text was found in the PDF.');
      result = await textToDocx(text, JSZip);
      filename = files[0].name.replace(/\.pdf$/i, '.docx');
    } else {
      throw new Error('Choose a supported conversion type.');
    }
    downloadBlob(result, filename);
    status.textContent = `Downloaded ${filename}.`;
  } catch (error) {
    console.error('File conversion failed:', error);
    status.textContent = error.message || 'The file could not be converted.';
    showNotification(error.message || 'The file could not be converted.', 'error');
  } finally {
    button.disabled = false;
  }
}
