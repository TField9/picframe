# PicFrame 网页版

给照片加边框的网页。照片只在打开网页的那台设备上处理，不上传，不需要服务器。

## 打开

在线用：<https://tfield9.github.io/picframe/>，手机和电脑都行。

它是一组静态文件，放到任何能放网页的地方也能用。在自己电脑上试：

```bash
python3 -m http.server 8000 --bind 127.0.0.1   # 在这个文件夹里运行
```

再用浏览器打开 `http://127.0.0.1:8000`。直接双击 `index.html` 打不开，浏览器不允许。正式放上网时必须是 https，否则不能做动态、不能存到手机。

## 能做什么

- 十种单张样式：留白、模糊渐隐、压印、蒙德里安、拍立得、撕拉片、胶片、幻灯机、理光 GR、A7M4。每张照片各选各的，也可以“用到全部照片”。
- 打开就能先用示例风景（代码画的，不是照片）试样式、调参数、看动态；选好的样子会用在放进来的第一张照片上。
- 四种拼图：双拼、双拼相纸、网格、长图。网格和长图可以放 2、3、4、6、9 张。从选中的那张起往后凑够张数，不够时往前借还没选样式的；用“前移”“后移”换位置。
- 相机相框：照片显示在相机屏幕里，相机可以放在照片的上、下、左、右，机身横着或竖着，大小、屏幕黑边、相机名字的字体和颜色都能调。竖照片和横照片各记各的摆法。
- 印拍摄参数、写签名或一句话，字体、颜色、大小可选，在预览里按住字可以拖动。
- 换样式时自动放一遍动态，点“看动态”可以再放。默认静音，点旁边的喇叭打开声音；导出的视频总是有声音的。
- 每种样式都有带声音的动态，拍立得吐片 4 秒，其余 3 秒：

  | 样式 | 动态 |
  | --- | --- |
  | 留白 | 水彩、暗房 |
  | 模糊渐隐 | 对焦 |
  | 压印 | 铜版压印 |
  | 蒙德里安 | 色块落下搭起来 |
  | 拍立得 | SX-70 吐片、显影 |
  | 撕拉片 | 撕开封面（封面的颜色和字可以改） |
  | 胶片 | 显影、灯箱 |
  | 幻灯机 | 过片（一次放 1–5 张）、对焦 |
  | 理光 GR、A7M4 | 快门 |
  | 拼图 | 照片一张张落下 |

- 导出照片或实况视频（带声音的 MP4）。视频可选画质：小和标准长边 1920，高清长边 2880。高清用 HEVC（和 iPhone 录像一样），细节留得更多；有的 Windows 和旧安卓放不了，发给别人用标准（H.264）更稳妥。画面越暗、越平滑，文件越小。

## 访客计数

网页没有自己的服务器，访客数记在免费的 [Abacus](https://abacus.jasoncameron.dev/) 上。打开网页时只请它把数字加一，不发送照片或别的内容；和访问任何网站一样，它能看到访客的 IP 地址。同一个浏览器只算一次，连不上时不显示。只有正式网址才会加一；自己部署时，改 `js/counter.js` 里的 `HOME` 和 `KEY`，不要的话删掉 `js/app.js` 里 `visits()` 那一行。

## 画质

- 普通的 JPG：压缩好的照片数据逐格搬进成品，只有边框、压着字的地方和照片边上不满一格的部分重新压缩。色彩空间、EXIF、定位照样保留，厂商的 MakerNote 也保留。
- 渐进式、黑白等少见的 JPG，以及 HEIC、TIFF：浏览器解开后整张存成最高质量的 JPG。
- 拼图要缩放、合成，所以整张重新压缩成最高质量的 JPG，拍摄信息用第一张的。网格和长图最多 6000 万像素。
- PNG 仍存 PNG，但浏览器只给 8 位颜色，16 位的会变成 8 位。

## 限制

- 只导出照片和视频，不导出系统的实况照片：手机网页存不了，这是系统的限制。
- HEIC 只有 Safari 打得开。
- HDR 不保留，成品是普通亮度。
- 双重曝光、水印、HDR 和手机实况自己的动态，只有 App 里有。
- 不支持 RAW，请先导出成 JPG。
- 字体用设备自带的，没有的会换成相近的，不同设备上看起来会有差别。
- 蒙德里安“取自照片”挑的是同样几种颜色，两种颜色很接近时，摆放的先后可能和 App 不同。
- 旧浏览器没有声音编码功能，做出的视频是无声的，做好时会提示。

## 文件

| 文件 | 做什么 |
| --- | --- |
| `js/layout.js` | 边距和排版 |
| `js/jpeg.js` | JPEG 的读、写和逐格照搬 |
| `js/photo.js` | 打开照片、EXIF、色彩空间 |
| `js/draw.js` | 画各种样式和字 |
| `js/surfaces.js` | 相纸、棉纸、墙面和压印的质地 |
| `js/motion.js`、`js/shaders.js` | 动态的时刻表和画法（WebGL2） |
| `js/bloom.js` | 水彩晕开的先后 |
| `js/sound.js` | 动态的声音 |
| `js/movie.js` | 编码、写 MP4 / zip |
| `js/export.js` | 导出 |
| `js/app.js` | 界面 |
| `js/sample.js` | 没选照片时的示例风景 |
| `js/counter.js` | 访客计数 |
| `follow/` | 作者的小红书和抖音码，点版权里的名字打开。自己部署时请换掉 |
| `tip/` | 打赏码。自己部署时请换成你自己的，或者删掉 `index.html` 里的 `tip` 按钮和 `js/app.js` 里相关的几行 |
| `cameras/` | 相机的图片 |

## 相机图片的版权

`cameras/` 里的不是自己拍的，版权归原权利人，没有取得授权：

- `gr4.webp`：理光 GR IV 机背，来自 Best Buy 商品页。
- `a7m4.webp`、`a7m4-large.webp`：索尼 A7M4 机背，来自索尼的新闻图（PixelShift Studio 转载）。
- `sx70.webp`：宝丽来 SX-70，拍立得“吐片”用，来自 Bukowskis 拍卖行第 1086631 号拍品的正面照。

PicFrame 免费使用；页面底下的咖啡杯是自愿打赏，不影响任何功能；每导出一次，咖啡涨一截，次数只记在你自己的浏览器里。本项目与理光、索尼、宝丽来没有关系。权利人如有异议，请提出，会马上删除。

要去掉相机相框：删掉 `cameras/`，再删掉 `js/app.js` 里 `STYLES` 的 `camera`、`sony` 两项，`js/layout.js` 里 `BACKS` 的内容，和 `js/motion.js` 里 `CHOICES` 的 `eject`。

## 声音来源

全部是真实录音，只做了剪切和音量调整。理光的是自己录的，其余来自 freesound.org，都是 CC0，可以自由使用。

| 动态 | 录音 | 作者 | 链接 |
|---|---|---|---|
| 拍立得显影、吐片 | SX-70 Polaroid Land Camera Operation | ExplosiveTamale | https://freesound.org/people/ExplosiveTamale/sounds/540889/ |
| 撕拉片 | Peeling Paper Up Close | Robo9418 | https://freesound.org/people/Robo9418/sounds/863466/ |
| 胶片显影：三滴药水、轻轻的水声 | wet ambiance（取三滴和四小段） | christophe1138 | https://freesound.org/people/christophe1138/sounds/554079/ |
| 灯箱：放胶片 | Overhead_Projector_Putting_Transparency_On | Duesenbert | https://freesound.org/people/Duesenbert/sounds/477957/ |
| 灯箱：灯管亮起 | Fluorescent lamp start 8 | gilligan_itm | https://freesound.org/people/gilligan_itm/sounds/145120/ |
| 水彩：颜料滴在纸上 | wet ambiance（取六下） | christophe1138 | https://freesound.org/people/christophe1138/sounds/554079/ |
| 水彩：户外的风和鸟 | Breeze, rustle and quiet birds | Daigah | https://freesound.org/people/Daigah/sounds/507713/ |
| 暗房：三滴药水、轻轻的水声 | wet ambiance（取三滴和一段） | christophe1138 | https://freesound.org/people/christophe1138/sounds/554079/ |
| 暗房：拉线开关 | Pull switch | TiesWijnen | https://freesound.org/people/TiesWijnen/sounds/456033/ |
| 压印 | S32-10 Old printing press; no motor noise | craigsmith | https://freesound.org/people/craigsmith/sounds/675545/ |
| 理光 GR 合焦两声、快门 | 自己录的，9 秒里拍了两次，用第一次 | — | — |
| 索尼快门 | Sony A7IV Camera Shutter | jeiteerei | https://freesound.org/people/jeiteerei/sounds/790442/ |
| 索尼合焦提示音 | beep.mp3 (AF beep) | athenspublic | https://freesound.org/people/athenspublic/sounds/266753/ |
| 幻灯机：过片、对焦 | Slide projector #2 | guyburns | https://freesound.org/people/guyburns/sounds/551486/ |
| 模糊渐隐：对焦环 | Praktica MTL5 - Focus ring | NorbertBoron | https://freesound.org/people/NorbertBoron/sounds/725281/ |
| 照片一张张放下 | card placed on table | filmfan87 | https://freesound.org/people/filmfan87/sounds/108395/ |
| 蒙德里安：小格子落下 | card placed on table | filmfan87 | https://freesound.org/people/filmfan87/sounds/108395/ |
| 蒙德里安：照片落下 | Slide projector #2（落片的一声，更沉） | guyburns | https://freesound.org/people/guyburns/sounds/551486/ |
