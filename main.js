let audioCtx;
let sourceNode;
let dspNode;
let analyserNode;
let isPlaying = false;
let audioBuffer = null;

// UI Elements
const fileUpload = document.getElementById('audio-upload');
const fileName = document.getElementById('file-name');
const playBtn = document.getElementById('play-btn');
const stopBtn = document.getElementById('stop-btn');
const bitDepthSlider = document.getElementById('bit-depth');
const bitDepthVal = document.getElementById('bit-depth-val');
const decimationSlider = document.getElementById('decimation');
const decimationVal = document.getElementById('decimation-val');
const canvas = document.getElementById('fft-canvas');
const canvasCtx = canvas.getContext('2d');
const spectroCanvas = document.getElementById('spectrogram-canvas');
const spectroCtx = spectroCanvas.getContext('2d');

let startTime = 0;
let maxDataArray = null;

// Konfiguracja Tooltipa (Podgląd wartości punktowych)
const tooltip = document.createElement('div');
tooltip.className = 'tooltip hidden';
tooltip.innerHTML = 'Freq: <span id="tt-freq">0</span> Hz<br>Amp: <span id="tt-amp">0</span> dB';
document.body.appendChild(tooltip);

function setupTooltip(canvasElem) {
    const wrapper = canvasElem.parentElement;
    const cx = document.createElement('div');
    cx.className = 'crosshair-x hidden';
    const cy = document.createElement('div');
    cy.className = 'crosshair-y hidden';
    wrapper.appendChild(cx);
    wrapper.appendChild(cy);

    canvasElem.addEventListener('mousemove', (e) => {
        const rect = canvasElem.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        
        // Obliczanie częstotliwości (Logarytmiczna oś X)
        const minFreq = 20;
        const maxFreq = audioCtx ? audioCtx.sampleRate / 2 : 22050; 
        const logRange = Math.log10(maxFreq / minFreq);
        const freq = minFreq * Math.pow(10, (x / rect.width) * logRange);
        
        // Obliczanie amplitudy (Liniowa oś Y względem dB)
        const minDb = analyserNode ? analyserNode.minDecibels : -100;
        const maxDb = analyserNode ? analyserNode.maxDecibels : -10;
        const ampRatio = (rect.height - y) / rect.height;
        const ampDb = minDb + ampRatio * (maxDb - minDb);
        
        document.getElementById('tt-freq').textContent = freq.toFixed(1);
        document.getElementById('tt-amp').textContent = ampDb.toFixed(1);
        
        cx.style.left = x + 'px';
        cy.style.top = y + 'px';
        cx.classList.remove('hidden');
        cy.classList.remove('hidden');
        
        tooltip.style.left = (e.clientX + 15) + 'px';
        tooltip.style.top = (e.clientY + 15) + 'px';
        tooltip.classList.remove('hidden');
    });
    
    canvasElem.addEventListener('mouseleave', () => {
        tooltip.classList.add('hidden');
        cx.classList.add('hidden');
        cy.classList.add('hidden');
    });
}

setupTooltip(canvas);
setupTooltip(spectroCanvas);

// Inicjalizacja płótna
function resizeCanvas() {
    const parent = canvas.parentElement;
    canvas.width = parent.clientWidth;
    canvas.height = parent.clientHeight;
    
    const spectroParent = spectroCanvas.parentElement;
    spectroCanvas.width = spectroParent.clientWidth;
    spectroCanvas.height = spectroParent.clientHeight;
}
window.addEventListener('resize', resizeCanvas);
setTimeout(resizeCanvas, 0);

// Inicjalizacja AudioContext i Workletów
async function initAudio() {
    if (audioCtx) return; 
    
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    
    try {
        await audioCtx.audioWorklet.addModule('dsp-processor.js');
    } catch (e) {
        console.error("Nie udało się załadować AudioWorklet:", e);
        fileName.textContent = "Błąd: Brak wsparcia lub błąd AudioWorklet";
    }
    
    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 2048; // Zapewnia 1024 słupki częstotliwości
    analyserNode.smoothingTimeConstant = 0.85; // Wygładzanie wykresu
    analyserNode.maxDecibels = -10; // Rozszerzenie zakresu do -10dB
}

// Obsługa wgrywania plików
fileUpload.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    fileName.textContent = "Wczytywanie i dekodowanie...";
    playBtn.disabled = true;
    stopAudio(); // Zatrzymujemy ew. poprzednie odtwarzanie
    
    try {
        const arrayBuffer = await file.arrayBuffer();
        
        if (!audioCtx) await initAudio();
        
        audioCtx.decodeAudioData(arrayBuffer, (buffer) => {
            audioBuffer = buffer;
            playBtn.disabled = false;
            fileName.textContent = file.name;
        }, (e) => {
            fileName.textContent = 'Błąd dekodowania pliku audio!';
            console.error(e);
        });
    } catch (err) {
        fileName.textContent = 'Błąd odczytu pliku.';
        console.error(err);
    }
});

// Odtwarzanie dźwięku i budowa grafu
playBtn.addEventListener('click', async () => {
    if (!audioBuffer) return;
    
    if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
    }
    
    if (isPlaying) {
        stopAudio();
    }
    
    sourceNode = audioCtx.createBufferSource();
    sourceNode.buffer = audioBuffer;
    sourceNode.loop = true;
    
    dspNode = new AudioWorkletNode(audioCtx, 'dsp-processor');
    
    updateDSPParams();
    
    // Graf: Źródło -> DSP (ADC/DAC) -> Analizator FFT -> Głośniki
    sourceNode.connect(dspNode);
    dspNode.connect(analyserNode);
    analyserNode.connect(audioCtx.destination);
    
    startTime = audioCtx.currentTime;
    maxDataArray = new Uint8Array(analyserNode.frequencyBinCount);
    
    sourceNode.start(0);
    isPlaying = true;
    
    playBtn.disabled = true;
    stopBtn.disabled = false;
    
    // Czyszczenie obu wykresów przy nowym odtwarzaniu
    canvasCtx.fillStyle = 'rgba(0,0,0,1)';
    canvasCtx.fillRect(0, 0, canvas.width, canvas.height);
    spectroCtx.fillStyle = 'rgba(0,0,0,1)';
    spectroCtx.fillRect(0, 0, spectroCanvas.width, spectroCanvas.height);
    
    drawFFT(); // Start pętli renderującej
});

function stopAudio() {
    if (sourceNode) {
        sourceNode.stop();
        sourceNode.disconnect();
        sourceNode = null;
    }
    if (dspNode) {
        dspNode.disconnect();
        dspNode = null;
    }
    isPlaying = false;
    playBtn.disabled = false;
    stopBtn.disabled = true;
}

stopBtn.addEventListener('click', stopAudio);

// Synchronizacja suwaków z wątkiem DSP
function updateDSPParams() {
    if (dspNode) {
        dspNode.port.postMessage({
            bits: parseInt(bitDepthSlider.value),
            decimation: parseInt(decimationSlider.value)
        });
    }
}

bitDepthSlider.addEventListener('input', (e) => {
    bitDepthVal.textContent = e.target.value + ' bit';
    updateDSPParams();
});

decimationSlider.addEventListener('input', (e) => {
    decimationVal.textContent = e.target.value + 'x';
    updateDSPParams();
});

// Pętla graficzna z użyciem requestAnimationFrame
let animationId;
function drawFFT() {
    if (!isPlaying) {
        cancelAnimationFrame(animationId);
        return;
    }
    
    animationId = requestAnimationFrame(drawFFT);
    
    const bufferLength = analyserNode.frequencyBinCount; 
    const dataArray = new Uint8Array(bufferLength);
    analyserNode.getByteFrequencyData(dataArray);
    
    // Aktualizacja wykresu Peak Hold (skumulowanego)
    for (let i = 0; i < bufferLength; i++) {
        if (dataArray[i] > maxDataArray[i]) {
            maxDataArray[i] = dataArray[i];
        }
    }
    
    // Czyszczenie ekranu (pełny kolor tła)
    canvasCtx.fillStyle = 'rgba(15, 23, 42, 1)';
    canvasCtx.fillRect(0, 0, canvas.width, canvas.height);
    
    spectroCtx.fillStyle = 'rgba(15, 23, 42, 1)';
    spectroCtx.fillRect(0, 0, spectroCanvas.width, spectroCanvas.height);
    
    // Rysowanie wykresów w skali logarytmicznej
    drawLogPath(canvasCtx, dataArray, canvas.width, canvas.height, false);
    drawLogPath(spectroCtx, maxDataArray, spectroCanvas.width, spectroCanvas.height, true);
}

function drawLogPath(ctx, dataArray, width, height, isPeak) {
    const minFreq = 20;
    const maxFreq = audioCtx.sampleRate / 2;
    const logRange = Math.log10(maxFreq / minFreq);
    const binCount = dataArray.length;
    
    ctx.beginPath();
    ctx.moveTo(0, height);
    
    for (let i = 1; i < binCount; i++) {
        const freq = i * maxFreq / binCount;
        if (freq < minFreq) continue;
        
        const x = (Math.log10(freq / minFreq) / logRange) * width;
        const val = dataArray[i];
        
        const h = (val / 255) * height;
        const y = height - h;
        
        ctx.lineTo(x, y);
    }
    
    ctx.lineTo(width, height);
    ctx.closePath();
    
    const gradient = ctx.createLinearGradient(0, height, 0, 0);
    if (isPeak) {
        gradient.addColorStop(0, 'rgba(139, 92, 246, 0.05)');
        gradient.addColorStop(1, 'rgba(139, 92, 246, 0.8)');
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(167, 139, 250, 1)';
        ctx.stroke();
    } else {
        gradient.addColorStop(0, 'rgba(59, 130, 246, 0.05)');
        gradient.addColorStop(1, 'rgba(59, 130, 246, 0.8)');
        ctx.fillStyle = gradient;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'rgba(96, 165, 250, 1)';
        ctx.stroke();
    }
}

