# VIN Scanner

App web (PWA) para ler VINs no pátio pelo celular e juntar numa lista.

- Código de barras (Code 39 da porta, Data Matrix, QR) com ZXing; texto do para-brisa com Tesseract.js (tudo roda no celular).
- Valida 17 caracteres, sem I/O/Q, e o dígito verificador (9ª posição).
- A lista fica só no celular (localStorage). Nenhum dado é enviado a servidor.

Bibliotecas em `lib/`: @zxing/library e @zxing/browser (Apache-2.0), tesseract.js e tesseract.js-core (Apache-2.0), dados `eng` do Tesseract.
