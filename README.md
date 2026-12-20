# Sayr Body (MVP Standalone)

Escultor de corpos acústicos e gerador de Impulse Responses (IR) offline-first, 100% autocontido e sem dependências externas.

## Recursos do MVP
- Motor híbrido em `OfflineAudioContext`: Banco Modal (16 ressonadores biquad bandpass por geometria física: cavidade 3D, placa retangular, membrana circular, tubo) + FDN de 8 canais com matriz ortogonal de Householder, atrasos primos e absorção por material (madeira, vidro, latão, pedra).
- Excitadores internos em tempo real (impulso de Dirac, clique de palheta, corda seca) + entrada ao vivo via microfone passando por `ConvolverNode`.
- Vista paramétrica isométrica + forma de onda e marcadores modais do IR gerado.
- Exportação de IR estéreo `.wav` (24-bit PCM ou 32-bit IEEE Float) normalizado e sem DC offset.

## Execução e Validação Local
```bash
npm run verify
python3 -m http.server 8103
```
Abra `http://localhost:8103` no navegador.
