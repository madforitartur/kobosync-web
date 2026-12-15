# KoboSync para Android (APK)

Invólucro Android (Capacitor) que abre o KoboSync em produção (`https://kobosync-web.vercel.app`).
Quando o site é atualizado, a app Android fica logo atualizada — só é preciso novo APK se mudares este invólucro.

## 1. Criar a chave de assinatura (uma só vez)

No PC (precisa do Java; `keytool` vem com ele):

```bash
keytool -genkeypair -v -keystore kobosync.keystore -alias kobosync \
  -keyalg RSA -keysize 2048 -validity 10000
```

Escolhe uma palavra-passe e guarda o ficheiro `kobosync.keystore` num sítio seguro (sem ele não consegues
atualizar a app por cima da instalada). **Nunca o coloques no repositório (é público).**

Converte-o para texto (base64):

- Linux/Mac: `base64 -w0 kobosync.keystore`
- Windows (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("kobosync.keystore"))`

## 2. Guardar os 4 segredos no GitHub

Repositório → Settings → Secrets and variables → Actions → New repository secret:

| Nome | Valor |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | o texto base64 do passo anterior |
| `ANDROID_KEYSTORE_PASSWORD` | a palavra-passe da keystore |
| `ANDROID_KEY_ALIAS` | `kobosync` |
| `ANDROID_KEY_PASSWORD` | a palavra-passe da chave (a mesma, se não pediu outra) |

## 3. Compilar o APK

Repositório → Actions → **Android APK** → *Run workflow* (opcionalmente com "Publicar também numa Release").
Demora uns 5–8 minutos. No fim, descarrega `KoboSync.apk` em *Artifacts* (ou na Release).

Sem os segredos o fluxo gera na mesma um APK de teste (`KoboSync-debug.apk`), mas esse não se atualiza por cima de um assinado.

## 4. Instalar no telemóvel

1. Passa o `.apk` para o telemóvel (ou descarrega-o lá).
2. Abre-o; se pedir, permite "Instalar apps desconhecidas" para a app que usaste (Chrome/Ficheiros).
3. Instala e abre o KoboSync.

## Limitações do WebView

- A leitura offline numa pasta escolhida (seletor de pastas do Chrome) não existe no WebView.
- Os ficheiros gerados pela app (conversões, exportações) são guardados em **Transferências**.
- O botão "Fechar a aplicação" fecha mesmo a app.
- A partilha com ficheiros pode não estar disponível; usa o ZIP.
