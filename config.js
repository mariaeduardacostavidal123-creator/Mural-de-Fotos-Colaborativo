/**
 * Configuração do Mural de Fotos Colaborativo
 * Envio direto ativado com token criptografado (AES-GCM)
 */
window.MURAL_CONFIG = {
  "github": {
    "owner": "mariaeduardacostavidal123-creator",
    "repo": "Mural-de-Fotos-Colaborativo",
    "branch": "main",
    "uploadsPath": "uploads"
  },
  "event": {
    "subtitle": "Mural de Memórias",
    "title": "Nosso Grande Dia",
    "date": "10 de Dezembro de 2026",
    "location": "Celebre e eternize cada instante conosco",
    "welcomeMessage": "Capture sorrisos, abraços e momentos inesquecíveis. Cada foto enviada por você entra instantaneamente no nosso álbum colaborativo.",
    "theme": "rose",
    "categories": [
      "Cerimônia",
      "Festa",
      "Família & Amigos",
      "Bastidores"
    ]
  },
  "auth": {
    "requirePin": false,
    "encryptedToken": "v1.JQ3tTYGL5HKkRiCB5EeTJA._Bv9JkQm-3D4M6jV.Ufc6sJ8Ttx6d0PDTff1JwNPg3Lwxkrb8l3cFIj3z2DtIQe27sRniCYUcaMLbBYVpak6gmm6ZU1_5YWnayYxoLqMTfmPYQWEun6Se2ItGfNx_LEReBUW6D9XG6hP_K5Ovgl780XJ9hbURoDc98A",
    "autoKey": "TIqm8bF4OkOksLK_BLOBBJvr",
    "pinHint": "Consulte o cartão na sua mesa"
  },
  "slideshow": {
    "intervalSeconds": 7,
    "pollIntervalSeconds": 20,
    "showQrOverlay": true
  },
  "upload": {
    "maxDimension": 1600,
    "jpegQuality": 0.84,
    "maxCaptionLength": 220
  }
};
