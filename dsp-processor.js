class DSPProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.bits = 16;
        this.decimation = 1;
        this.counter = 0;
        this.lastSamples = [];

        // Odbieranie wiadomości ze zmianami parametrów z wątku UI
        this.port.onmessage = (event) => {
            if (event.data.bits !== undefined) {
                this.bits = event.data.bits;
            }
            if (event.data.decimation !== undefined) {
                this.decimation = event.data.decimation;
            }
        };
    }

    process(inputs, outputs, parameters) {
        const input = inputs[0];
        const output = outputs[0];
        
        if (!input || !input.length) return true;

        const channelCount = input.length;
        const steps = Math.pow(2, this.bits) - 1;

        // Inicjalizacja bufora dla ZOH (Zero-Order Hold)
        if (this.lastSamples.length !== channelCount) {
            this.lastSamples = new Array(channelCount).fill(0);
        }

        for (let i = 0; i < input[0].length; i++) {
            // Decymacja: Sprawdzamy czy to jest N-ta próbka
            if (this.counter % this.decimation === 0) {
                // Czas na pobranie próbki
                for (let ch = 0; ch < channelCount; ch++) {
                    let sample = input[ch][i];
                    
                    // Symulacja ADC (Kwantyzacja)
                    if (this.bits < 16) {
                        // Mapowanie [-1, 1] na [0, steps]
                        let val = (sample + 1.0) * 0.5 * steps;
                        val = Math.round(val);
                        // Mapowanie z powrotem na [-1, 1]
                        sample = (val / steps) * 2.0 - 1.0;
                    }

                    this.lastSamples[ch] = sample;
                    output[ch][i] = sample;
                }
            } else {
                // Symulacja DAC z ZOH: podtrzymujemy ostatnią wartość
                for (let ch = 0; ch < channelCount; ch++) {
                    output[ch][i] = this.lastSamples[ch];
                }
            }
            
            this.counter++;
            // Zabezpieczenie przed przepełnieniem licznika (nie powinno się zdarzyć szybko, ale dla pewności)
            if (this.counter >= 441000000) { 
                this.counter = 0; 
            }
        }

        return true;
    }
}

registerProcessor('dsp-processor', DSPProcessor);
