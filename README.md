# WeirdCam

A camera web app that makes your camera, photos and videos look weird: ASCII, 1-bit dithering, CRT, 8mm film, thermal paper and more, all inside a see-through Y2K gadget.

No dependencies, no build step. Pictures are processed on your device and are never uploaded.

**Try it: https://kaaisz.github.io/weirdcam/**

[日本語の説明はこちら](#日本語)

## Filters

| Filter | Look | Adjustable |
|---|---|---|
| Normal | No filter, colour adjustments only | |
| Pixel | Mosaic | Pixel size |
| ASCII | Text characters | Character size, 5 character sets, background colour |
| 1bit | Dithered dots | Dot size, Bayer / Atkinson / pattern |
| Blur | Soft focus | Strength |
| CRT | Old television | Scanline size, glitch |
| 8mm | Home video | Blur strength, glitch |
| Thermal | Receipt printer | Dot size, print fade |

Every filter can also be combined with:

- Colour, mono, or two colours of your choice
- Brightness, contrast, saturation, hue and invert
- Noise, in mono or colour

## How to use

- **Change filters:** turn the dial (drag, tap, scroll or arrow keys), or tap a filter name on the display.
- **Camera:** starts the camera. Press it again to switch between front and back.
- **Open:** choose a photo or video. On a computer you can also drag and drop a file.
- **Settings:** fine adjustments, aspect ratio (the camera fills the display by default), pause, reset and language.
- **Save:** press the blue shutter button or the Space key. On iPhone, choose "Save Image" in the share sheet. On a computer, the picture is downloaded.

Languages: English, 简体中文, 繁體中文, 한국어, 日本語

## Run it locally

```bash
python3 -m http.server 8765
```

Then open http://localhost:8765. Browsers only allow the camera over HTTPS or on localhost, so to use the camera on a phone, open the published site.

---

## 日本語

カメラの映像や写真、動画を「変な見た目」にする Web アプリです。ASCII、1bit、ブラウン管、8ミリビデオ、感熱紙などのフィルタを、中身の透けた Y2K 風ガジェットで切り替えて遊べます。

依存ライブラリもビルドも不要です。画像の処理は端末の中だけで行い、どこにも送信しません。

**使ってみる: https://kaaisz.github.io/weirdcam/**

### フィルタ

| フィルタ | 見た目 | 調整できるもの |
|---|---|---|
| 通常 | フィルタなし（色の調整のみ） | |
| ピクセル | モザイク | ピクセルの大きさ |
| ASCII | 文字で描いた絵 | 文字の大きさ、文字セット5種、背景色 |
| 1bit | 点描のようなディザ | ドットの大きさ、Bayer / Atkinson / パターン |
| Blur | ぼかし | 強さ |
| CRT | ブラウン管テレビ | 走査線の太さ、グリッチ |
| 8mm | 8ミリビデオ | ぼかしの強さ、グリッチ |
| 感熱紙 | レシートの印刷 | ドットの大きさ、印字のかすれ |

どのフィルタでも、次の調整を組み合わせられます。

- カラー / モノクロ / 好きな2色
- 明るさ、コントラスト、彩度、色相、反転
- ノイズ（モノクロ / カラー）

### 使い方

- **フィルタを変える:** ダイヤルを回します（ドラッグ、タップ、ホイール、矢印キー）。液晶に出るフィルタ名のタップでも選べます。
- **カメラ:** カメラを起動します。もう一度押すと、前後のカメラが切り替わります。
- **開く:** 写真や動画を選びます。パソコンではドラッグ&ドロップも使えます。
- **設定:** 細かい調整、縦横比（カメラは初期設定で画面にフィット）、一時停止、リセット、言語の切り替え。
- **保存:** 青いシャッターボタンか Space キーを押します。iPhone では共有シートの「画像を保存」を選び、パソコンではダウンロードされます。

### 手元で動かす

```bash
python3 -m http.server 8765
```

http://localhost:8765 を開きます。ブラウザのカメラは HTTPS か localhost でしか使えないため、スマートフォンでカメラを使うときは公開ページを開いてください。
