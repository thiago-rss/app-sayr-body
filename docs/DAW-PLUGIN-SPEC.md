# Sayr Body — Especificação de Plugin DAW (JUCE 8 / C++20)

## 1. Identidade e Formatos Alvo
- **Tipo:** Audio Effect (Convolver & Escultor Acústico Paramétrico de IR)
- **Formatos:** VST3, Audio Unit (AU / macOS), AUv3 (macOS/iOS), Standalone
- **Configuração de Canais:** Stereo-in / Stereo-out (suporte opcional Mono-in / Stereo-out)
- **Latência Reportada:** 0 amostras (convolução FFT particionada não-uniforme via `juce::dsp::Convolution`)
- **Paridade de Presets:** Leitura e escrita nativa do schema `.sayrpack/v3` (`app: "sayr-body"`) + exportação/importação WAV 24/32-bit float

## 2. Arquitetura DSP em Tempo Real (Lock-Free)
1. **Audio Thread (`processBlock`):**
   - Zero alocações de memória, zero mutexes bloqueantes e zero I/O de disco.
   - Bloco de convolução estéreo gerenciado por `juce::dsp::Convolution` (head partition direta no domínio do tempo + tail partitions FFT).
   - Mix Dry/Wet suave via `juce::SmoothedValue<float>` (rampa de 20 ms) e ganho de saída (`output_trim_db`) com proteção anti-denormal (`juce::ScopedNoDenormals`).
   - Exciter interno opcional (Dirac, Pluck, Pink Noise) disponível apenas para audição/calibração no plugin via gatilho atômico.
2. **Background IR Synthesis Thread (`IRSynthesisWorker : juce::Thread`):**
   - Recebe snapshots de parâmetros via fila lock-free (ou `std::atomic<uint32_t>` de geração) com debounce de ~60–90 ms.
   - Sintetiza o impulso estéreo no `sampleRate` nativo do host combinando:
     - Banco de modos próprios por geometria (`cavity`, `plate`, `membrane`, `tube`) e material (`wood`, `glass`, `brass`, `stone`).
     - Cauda difusa via FDN Householder de 8 canais com amortecimento dependente de frequência.
     - Pré-atraso (`predelay_ms`), largura estéreo M/S (`stereo_width`), filtro tilt espectral (`tilt_db`), HPF (`low_cut_hz`), reversão (`reverse_ir`), inversão de fase (`invert_phase`) e normalização (`peak` / `rms`).
   - Envia o buffer estéreo pronto para `juce::dsp::Convolution::loadImpulseResponse(...)`, que executa o crossfade interno lock-free sem cliques no áudio.

## 3. Mapeamento APVTS (`AudioProcessorValueTreeState`)

| ID APVTS | Controle Web | Tipo JUCE | Faixa / Opções | Padrão |
| :--- | :--- | :--- | :--- | :--- |
| `geometry` | `sel-geometry` | `AudioParameterChoice` | `cavity, plate, membrane, tube` | `cavity` |
| `material` | `sel-material` | `AudioParameterChoice` | `wood, glass, brass, stone` | `wood` |
| `dim_x` | `rng-x` | `AudioParameterFloat` | `0.3 .. 4.0 m` | `1.2` |
| `dim_y` | `rng-y` | `AudioParameterFloat` | `0.3 .. 4.0 m` | `0.8` |
| `dim_z` | `rng-z` | `AudioParameterFloat` | `0.2 .. 3.0 m` | `0.5` |
| `damping` | `rng-damp` | `AudioParameterFloat` | `0.0 .. 1.0` | `0.35` |
| `brightness` | `rng-bright` | `AudioParameterFloat` | `0.0 .. 1.0` | `0.65` |
| `modal_fdn_mix` | `rng-mix` | `AudioParameterFloat` | `0.0 .. 1.0` | `0.50` |
| `duration_sec` | `rng-dur` | `AudioParameterFloat` | `0.3 .. 6.0 s` | `1.6` |
| `predelay_ms` | `rng-predelay` | `AudioParameterFloat` | `0 .. 120 ms` | `0` |
| `stereo_width` | `rng-width` | `AudioParameterFloat` | `0.0 .. 1.0` | `0.85` |
| `tilt_db` | `rng-tilt` | `AudioParameterFloat` | `-12.0 .. +12.0 dB` | `0.0` |
| `low_cut_hz` | `rng-lowcut` | `AudioParameterFloat` | `20 .. 400 Hz` (skew log) | `20` |
| `reverse_ir` | `btn-reverse-ir` | `AudioParameterBool` | `false / true` | `false` |
| `invert_phase` | `btn-invert-phase` | `AudioParameterBool` | `false / true` | `false` |
| `norm_mode` | `sel-norm` | `AudioParameterChoice` | `peak, rms` | `peak` |
| `wet_mix` | `rng-wet` | `AudioParameterFloat` | `0.0 .. 1.0` | `0.80` |
| `output_trim_db` | `rng-trim` | `AudioParameterFloat` | `-12.0 .. +6.0 dB` | `0.0` |
| `bypass` | `btn-bypass` | `AudioParameterBool` | `false / true` | `false` |

## 4. Persistência, A/B e UI
- **Estado do Host:** `getStateInformation` / `setStateInformation` serializam a árvore APVTS + snapshots dos slots A/B.
- **Visualização:** Componente `BodyVisualComponent` (60 fps via `juce::Timer`) alternando entre forma de onda do IR e espectro de decaimento modal (L/M/H RT60).
- **Automação DAW:** `wet_mix`, `output_trim_db` e `bypass` operam em taxa de áudio sem recomputar o IR; parâmetros estruturais disparam recomputação assíncrona com crossfade seguro.
