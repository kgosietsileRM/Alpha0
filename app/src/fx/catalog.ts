import type { Processor, Dial } from '@/reel/specs';
import type { Settings } from '@/reel/types';

// A single definition describes a channel insert, a rack module and its node.
// For artwork, the first dial is the historic primary effect track; the others
// use the usual lazy detail channels (including mix). No extra project schema.
export const colors = {
  Voice: '#65dfc5',
  Modulation: '#ac9bf9',
  Creative: '#f59c78',
  Cinematic: '#fac176',
  Illustration: '#69d6d7',
  Distortion: '#ec90b6',
};
type Group = keyof typeof colors;
type Programs = Record<string, Settings>;
interface Module extends Processor {
  group: Group;
  programs: Programs;
}
interface Lens extends Module {
  layer: string;
  primary: string;
}
const sound = (
  group: Group,
  title: string,
  icon: string,
  about: string,
  params: Processor['params'],
  programs: Programs
): Module => ({ type: 'audio', group, title, icon, about, params, programs });
const picture = (
  layer: string,
  group: Group,
  title: string,
  icon: string,
  about: string,
  params: Processor['params'],
  programs: Programs
): Lens => ({
  type: 'image',
  layer,
  group,
  title,
  icon,
  about,
  primary: Object.keys(params)[0],
  params: { ...params, mix: ['Mix', 0, 100, 100, '%'] },
  programs,
});
const mix = (v = 100): Dial => ['Mix', 0, 100, v, '%'];
const rate = (v: number): Dial => ['Rate', 0.05, 16, v, 'Hz', 0.01];
const spread: Dial = ['Stereo phase', 0, 180, 90, '°'];
const depth: Dial = ['Depth', 0, 100, 75, '%'];
const feedback: Dial = ['Feedback', -90, 90, 44, '%'];
const shape: Dial = ['Shape', 0, 100, 15, '%'];
const release: Dial = ['Release', 15, 600, 95, 'ms'];
export const soundTools = {
  avDeEsser: sound(
    'Voice',
    'De-esser',
    'AudioLines',
    'Reduce sharp S sounds above the threshold without ducking the whole voice.',
    {
      threshold: ['Threshold', -60, -3, -26, 'dB', 0.5],
      hz: ['Sibilance', 2200, 11000, 5700, 'Hz'],
      range: ['Reduction', 0, 24, 9, 'dB', 0.5],
      release,
      mix: mix(),
    },
    {
      'Soft esses': { threshold: -32, hz: 6900, range: 6, release: 55 },
      'Bright mic': { threshold: -30, hz: 4600, range: 14, release: 78 },
    }
  ),
  avHum: sound(
    'Voice',
    'Hum remover',
    'Filter',
    'Notch out mains hum and its harmonics. Tune the fundamental to the recording.',
    {
      hz: ['Mains', 40, 80, 50, 'Hz', 0.1],
      harmonics: ['Harmonics', 0, 7, 3],
      q: ['Selectivity', 4, 60, 25, 'Q', 0.5],
      mix: mix(),
    },
    {
      '50 Hz mains': { hz: 50, harmonics: 4, q: 32 },
      '60 Hz mains': { hz: 60, harmonics: 4, q: 32 },
      'Wide buzz': { hz: 50, harmonics: 7, q: 9 },
    }
  ),
  avDenoise: sound(
    'Voice',
    'Noise reduction',
    'Wind',
    'Suppress low-level noise independently in four bands. Set the floor just above room tone.',
    {
      floor: ['Noise floor', -78, -18, -43, 'dB', 0.5],
      range: ['Reduction', 0, 42, 17, 'dB', 0.5],
      treble: ['Hiss bias', -12, 18, 4, 'dB', 0.5],
      release,
      mix: mix(),
    },
    {
      'Quiet booth': { floor: -56, range: 10, treble: 1, release: 160 },
      'Tape hiss': { floor: -42, range: 22, treble: 11, release: 80 },
      'Street mic': { floor: -35, range: 26, treble: 3, release: 142 },
    }
  ),
  avPresence: sound(
    'Voice',
    'Vocal presence',
    'Mic',
    'Lift vocal clarity with a focused bell, a high air shelf and low-mid cleanup.',
    {
      clarity: ['Clarity', -6, 12, 4, 'dB', 0.5],
      hz: ['Focus', 1100, 6000, 3100, 'Hz'],
      air: ['Air', -6, 10, 2, 'dB', 0.5],
      mud: ['De-mud', 0, 10, 2, 'dB', 0.5],
      mix: mix(),
    },
    {
      Narration: { clarity: 3, hz: 2350, air: 1, mud: 4 },
      'Open top': { clarity: 5, hz: 4200, air: 5, mud: 1 },
    }
  ),
  avChorus: sound(
    'Modulation',
    'Chorus',
    'Waves',
    'Layer two detuned copies with independent, slowly moving stereo delays.',
    {
      rate: rate(0.48),
      depth: ['Depth', 0, 12, 4, 'ms', 0.1],
      time: ['Base delay', 13, 40, 21, 'ms', 0.1],
      spread,
      mix: mix(42),
    },
    {
      'Silk doubles': { rate: 0.28, depth: 2.7, time: 28, spread: 140, mix: 36 },
      'Sea glass': { rate: 1.15, depth: 6, time: 16, spread: 170, mix: 52 },
    }
  ),
  avFlanger: sound(
    'Modulation',
    'Flanger',
    'WavesLadder',
    'Sweep a short comb delay. Negative feedback reverses the resonances.',
    {
      rate: rate(0.23),
      depth,
      time: ['Sweep', 0.2, 12, 4, 'ms', 0.1],
      feedback,
      spread,
      mix: mix(50),
    },
    {
      'Jet sweep': { rate: 0.15, depth: 96, time: 7, feedback: 72, spread: 40 },
      'Hollow metal': { rate: 0.88, time: 2, feedback: -63, spread: 150 },
    }
  ),
  avPhaser: sound(
    'Modulation',
    'Phaser',
    'Orbit',
    'Move a bank of all-pass filters through the spectrum to carve sweeping notches.',
    {
      rate: rate(0.32),
      depth,
      hz: ['Center', 100, 3000, 740, 'Hz'],
      stages: ['Stage pairs', 1, 6, 3],
      feedback,
      spread,
      mix: mix(50),
    },
    {
      'Slow orbit': { rate: 0.13, stages: 2, feedback: 29, spread: 140 },
      'Deep swirl': { rate: 0.72, depth: 91, hz: 520, stages: 5, feedback: 60 },
    }
  ),
  avTremolo: sound(
    'Modulation',
    'Tremolo',
    'Activity',
    'Pulse the volume. Raise Shape to move from a sine swell toward hard chops.',
    {
      rate: rate(4),
      depth,
      shape,
      spread: ['Stereo phase', 0, 180, 0, '°'],
    },
    {
      'Amp sway': { rate: 3.25, depth: 49, shape: 5 },
      Chopper: { rate: 7.5, depth: 100, shape: 94 },
      Alternating: { rate: 1.25, depth: 80, spread: 180 },
    }
  ),
  avPan: sound(
    'Modulation',
    'Auto-pan',
    'ArrowLeftRight',
    'Sweep the stereo balance between left and right with a shaped oscillator.',
    {
      rate: rate(0.65),
      depth,
      shape,
      phase: ['Start phase', -180, 180, 0, '°'],
    },
    {
      'Wide drift': { rate: 0.19, depth: 91, shape: 0 },
      Bounce: { rate: 2, depth: 100, shape: 67, phase: 90 },
    }
  ),
  avPitch: sound(
    'Creative',
    'Pitch shifter',
    'ArrowUpDown',
    'Transpose without changing clip length. Longer grains suit low tones; shorter grains keep attacks tight.',
    {
      shift: ['Semitones', -24, 24, 7, 'st'],
      cents: ['Fine', -100, 100, 0, 'ct'],
      grain: ['Grain', 16, 110, 60, 'ms'],
      mix: mix(),
    },
    {
      'Deep voice': { shift: -5, grain: 68 },
      'Octave up': { shift: 12, grain: 50 },
      'Double track': { shift: 0, cents: 14, grain: 45, mix: 48 },
    }
  ),
  avCrush: sound(
    'Creative',
    'Bitcrusher',
    'Binary',
    'Quantize the amplitude and hold samples for a stepped, low-resolution sound.',
    {
      bits: ['Bit depth', 2, 16, 7, 'bit'],
      hold: ['Sample hold', 1, 48, 4, '×'],
      mix: mix(85),
    },
    { Handheld: { bits: 5, hold: 6, mix: 100 }, 'Dusty drums': { bits: 9, hold: 3, mix: 70 } }
  ),
  avRing: sound(
    'Creative',
    'Ring modulator',
    'AudioWaveform',
    'Multiply the signal by a carrier to generate metallic sidebands and robotic voices.',
    {
      hz: ['Carrier', 1, 4000, 96, 'Hz', 0.1],
      shape,
      spread: ['Stereo phase', 0, 180, 0, '°'],
      mix: mix(75),
    },
    { Intercom: { hz: 38, shape: 50, mix: 60 }, Bells: { hz: 524, shape: 4, spread: 75, mix: 92 } }
  ),
  avOverdrive: sound(
    'Creative',
    'Overdrive',
    'Flame',
    'Push an asymmetric amplifier into clipping, then shape the brightness and output level.',
    {
      drive: ['Drive', 0, 42, 19, 'dB', 0.5],
      tone: ['Tone', 0, 100, 62, '%'],
      bias: ['Asymmetry', -75, 75, 22, '%'],
      trim: ['Output', -36, 0, -8, 'dB', 0.5],
      mix: mix(78),
    },
    {
      'Amber amp': { drive: 12, tone: 45, bias: 10, trim: -7, mix: 62 },
      'Fuzz box': { drive: 35, tone: 80, bias: 38, trim: -10, mix: 95 },
    }
  ),
};

const angle: Dial = ['Angle', -180, 180, 30, '°'];
const pivot: Record<string, Dial> = {
  centerX: ['Center X', 0, 100, 50, '%'],
  centerY: ['Center Y', 0, 100, 50, '%'],
};
const light: Record<string, Dial> = {
  lightX: ['Light X', 0, 100, 32, '%'],
  lightY: ['Light Y', 0, 100, 29, '%'],
};
const size: Dial = ['Radius', 5, 160, 55, '%'];
const ink: Record<string, Dial> = {
  inkHue: ['Ink hue', 0, 360, 232, '°'],
  inkSat: ['Ink saturation', 0, 100, 36, '%'],
  inkLight: ['Ink lightness', 0, 100, 11, '%'],
};
const rim: Dial = ['Width', 1, 40, 7, 'px'];
const rotate: Dial = ['Rotation', -180, 180, 0, '°'];
export const pictureTools = {
  avSmartSmear: picture(
    'smartSmear',
    'Cinematic',
    'Smart Smear',
    'MoveUpRight',
    'Trail the current silhouette using its motion and optional art-directed distance and angle.',
    {
      length: ['Manual distance', 0, 200, 18, 'px'],
      smearAngle: ['Manual direction', -180, 180, 0, '°'],
      autoMotion: ['Motion following', 0, 300, 100, '%'],
      trailOpacity: ['Trail opacity', 0, 100, 65, '%'],
    },
    {
      'Motion only': { length: 0, autoMotion: 150, trailOpacity: 70 },
      'Graphic smear': { length: 64, smearAngle: 0, autoMotion: 0, trailOpacity: 90 },
      'Whip pan': { length: 0, smearAngle: 0, autoMotion: 240, trailOpacity: 45 },
      'Cartoon smear': { length: 120, smearAngle: 0, autoMotion: 0, trailOpacity: 100 },
      'Soft trail': { length: 28, autoMotion: 60, trailOpacity: 50 },
    }
  ),
  avRadialSmear: picture(
    'radialSmear',
    'Cinematic',
    'Radial Smear',
    'Sunrise',
    'Streak the silhouette outward from a centre — or inward with a negative distance — for speed lines with no single direction.',
    {
      length: ['Distance', -200, 200, 48, 'px'],
      centerX: ['Centre X', 0, 100, 50, '%'],
      centerY: ['Centre Y', 0, 100, 50, '%'],
      trailOpacity: ['Trail opacity', 0, 100, 65, '%'],
    },
    {
      'Speed burst': { length: 130, trailOpacity: 80 },
      Collapse: { length: -110, trailOpacity: 85 },
      'Soft rays': { length: 64, trailOpacity: 40 },
    }
  ),
  avDirectionalBlur: picture(
    'directionalBlur',
    'Cinematic',
    'Directional blur',
    'MoveUpRight',
    'Streak pixels along an angle in composition space, fading out at the ends.',
    {
      length: ['Distance', 0, 200, 28, 'px'],
      angle,
      falloff: ['Falloff', 0, 100, 50, '%'],
    },
    { 'Speed lines': { length: 72, angle: 0 }, 'Falling rain': { length: 39, angle: 104, mix: 73 } }
  ),
  avZoomBlur: picture(
    'zoomBlur',
    'Cinematic',
    'Radial zoom blur',
    'ZoomIn',
    'Draw motion trails radiating out from an adjustable vanishing point.',
    {
      amount: ['Zoom', 0, 100, 26, '%'],
      falloff: ['Falloff', 0, 100, 50, '%'],
      ...pivot,
    },
    { 'Push in': { amount: 14, centerY: 44 }, 'Warp speed': { amount: 76, centerY: 62 } }
  ),
  avGaussianBlur: picture(
    'gaussianBlur',
    'Cinematic',
    'Gaussian blur',
    'Blend',
    'Soften the picture with a true gaussian falloff: three box passes approximate the bell curve in associated alpha.',
    {
      radius: ['Radius', 0, 120, 10, 'px'],
      stretch: ['Stretch', -90, 90, 0, '%'],
    },
    {
      'Gentle soften': { radius: 4 },
      'Soft glow': { radius: 26 },
      'Deep bokeh': { radius: 64 },
    }
  ),
  avFrostGlass: picture(
    'frostGlass',
    'Cinematic',
    'Frosted glass',
    'Layers',
    'Blur what is behind the pane, lift its colour, milk it toward a pale tint and light the inner edges like thick glass. The pane itself always stays solid — the effect only changes what shows through it.',
    {
      radius: ['Frost', 0, 120, 16, 'px'],
      milk: ['Milk', 0, 100, 26, '%'],
      saturation: ['Saturation', -100, 100, 16, '%'],
      edge: ['Edge light', 0, 100, 40, '%'],
      angle,
      glassHue: ['Tint hue', 0, 360, 212, '°'],
      glassSat: ['Tint saturation', 0, 100, 22, '%'],
      glassLight: ['Tint lightness', 0, 100, 86, '%'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
      edgeFade: ['Edge fade', 0, 100, 50, '%'],
    },
    {
      'Frosted pane': { radius: 24, milk: 30, saturation: 20, edge: 46 },
      'Clear glaze': { radius: 7, milk: 10, saturation: 8, edge: 20 },
      'Deep frost': { radius: 52, milk: 44, saturation: 10, edge: 60 },
      'Full fill': { radius: 24, milk: 30, saturation: 20, edge: 46, fillMix: 100 },
    }
  ),
  avBackdropBlur: picture(
    'backdropBlur',
    'Cinematic',
    'Background blur',
    'Droplets',
    'Blur the composite behind this layer, seen through the layer shape itself: a backdrop filter rather than a blur of the layer pixels. Give a rectangle or shape this effect and everything behind it frosts through it. Fill mix blends the fill colour over the refraction and never thins the object itself — over an empty backdrop there is nothing to refract, so the object stays exactly as drawn. Edge fade fades the blur strength itself out at the silhouette edge — the object edge stays crisp while the blurred background settles back to sharp. The object\u2019s own stroke is never redrawn by the effect unless Keep stroke is dialled down.',
    {
      radius: ['Blur radius', 0, 120, 16, 'px'],
      stretch: ['Stretch', -90, 90, 0, '%'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
      edgeFade: ['Edge fade', 0, 100, 50, '%'],
    },
    {
      'Soft backdrop': { radius: 10, edgeFade: 45 },
      'Deep frost': { radius: 36, edgeFade: 60 },
      'Studio bokeh': { radius: 64, edgeFade: 75 },
      'Fill shows through': { radius: 24, fillMix: 100 },
      'Silky falloff': { radius: 28, edgeFade: 90 },
    }
  ),
  avBackdropSoften: picture(
    'backdropSoftFocus',
    'Cinematic',
    'Backdrop soft focus',
    'Sparkles',
    'Soften the composite behind the shape without flattening it: the backdrop is mixed toward a blurred copy so detail survives at large radii instead of turning to mud, and the treatment strength fades out at the shape edge instead of ending in a hard cut.',
    {
      radius: ['Blur radius', 0, 120, 28, 'px'],
      soften: ['Soften', 0, 100, 75, '%'],
      softDetail: ['Detail', 0, 100, 0, '%'],
      stretch: ['Stretch', -90, 90, 0, '%'],
      edgeFade: ['Edge fade', 0, 100, 50, '%'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      'Gentle haze': { radius: 16, soften: 55 },
      'Soft focus': { radius: 30, soften: 75 },
      'Dreamy backdrop': { radius: 52, soften: 90, edgeFade: 75 },
      'Detail soft focus': { radius: 44, soften: 85, softDetail: 35, edgeFade: 70 },
    }
  ),
  avGlassPane: picture(
    'glassPane',
    'Cinematic',
    'Glass pane',
    'Layers',
    'A frosted pane over the backdrop: blur and milk whatever is behind the shape, lift its colour, then light the shape edges so the pane reads as thick glass. The pane itself always stays solid — the effect only changes what shows through it.',
    {
      radius: ['Frost', 0, 120, 20, 'px'],
      paneMilk: ['Milk', 0, 100, 34, '%'],
      paneSat: ['Saturation', -100, 100, 18, '%'],
      paneEdge: ['Edge light', 0, 100, 55, '%'],
      angle,
      paneHue: ['Tint hue', 0, 360, 205, '°'],
      paneTintSat: ['Tint saturation', 0, 100, 26, '%'],
      paneTintLight: ['Tint lightness', 0, 100, 84, '%'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
      edgeFade: ['Edge fade', 0, 100, 50, '%'],
    },
    {
      'Frosted pane': { radius: 26, paneMilk: 38, paneSat: 22, paneEdge: 60 },
      'Clear glaze': { radius: 8, paneMilk: 12, paneSat: 10, paneEdge: 24 },
      'Deep frost': { radius: 56, paneMilk: 48, paneSat: 12, paneEdge: 70 },
      'Full fill': { radius: 26, paneMilk: 38, paneSat: 22, paneEdge: 60, fillMix: 100 },
    }
  ),
  avBackdropTint: picture(
    'backdropTint',
    'Cinematic',
    'Backdrop tint',
    'PaintBucket',
    'Grade only what is behind the shape: soften, saturate and hue-shift the backdrop, then wash it toward a tint colour, all contained by the layer alpha.',
    {
      amount: ['Tint', 0, 100, 45, '%'],
      tintSaturation: ['Saturation', -100, 100, 0, '%'],
      tintHueShift: ['Hue shift', -180, 180, 0, '°'],
      washHue: ['Wash hue', 0, 360, 24, '°'],
      washSat: ['Wash saturation', 0, 100, 70, '%'],
      washLight: ['Wash lightness', 0, 100, 62, '%'],
      tintRadius: ['Soften', 0, 80, 0, 'px'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      'Warm wash': { amount: 40, washHue: 24, washSat: 70, washLight: 62, tintSaturation: 10 },
      'Cool grade': { amount: 35, washHue: 210, washSat: 45, washLight: 55, tintHueShift: -18 },
      'Neon backdrop': { amount: 55, washHue: 300, washSat: 85, washLight: 58, tintSaturation: 35 },
    }
  ),
  avBackdropPixel: picture(
    'backdropPixel',
    'Cinematic',
    'Backdrop pixelate',
    'Grid2X2',
    'Pixelate the backdrop behind the shape while the shape itself stays crisp: coarse cells sampled from the composite beneath.',
    {
      cells: ['Cell size', 2, 120, 16, 'px'],
      pixelSoften: ['Soften', 0, 40, 0, 'px'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      Coarse: { cells: 28 },
      'Fine mosaic': { cells: 10 },
      'Soft mosaic': { cells: 18, pixelSoften: 8 },
    }
  ),
  avBackdropMono: picture(
    'backdropMono',
    'Cinematic',
    'Backdrop mono',
    'CircleDashed',
    'Turn the backdrop behind the shape black and white, with optional softening and contrast, while the shape colour stays untouched.',
    {
      amount: ['Amount', 0, 100, 100, '%'],
      monoRadius: ['Soften', 0, 80, 0, 'px'],
      monoContrast: ['Contrast', -100, 100, 0, '%'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      'Mono backdrop': { amount: 100, monoContrast: 24 },
      'Faded mono': { amount: 70, monoContrast: -18, monoRadius: 6 },
      'Hard mono': { amount: 100, monoContrast: 32 },
    }
  ),
  avBackdropWave: picture(
    'backdropWave',
    'Cinematic',
    'Backdrop wave',
    'Waves',
    'Displace the backdrop behind the shape with a travelling sine wave, like heat shimmer or water seen through glass; speed animates with the frame.',
    {
      amount: ['Amplitude', 0, 90, 20, 'px'],
      wavePeriod: ['Wavelength', 5, 400, 100, '%'],
      waveFrequency: ['Speed', -300, 300, 60, '%'],
      waveSoften: ['Soften', 0, 40, 0, 'px'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      'Heat shimmer': { amount: 14, wavePeriod: 60, waveFrequency: 120 },
      'Water ripple': { amount: 26, wavePeriod: 140, waveFrequency: 55 },
      'Glass warp': { amount: 44, wavePeriod: 220, waveFrequency: 24, waveSoften: 4 },
    }
  ),
  avBackdropSharpen: picture(
    'backdropSharpen',
    'Cinematic',
    'Backdrop sharpen',
    'Aperture',
    'Sharpen the composite behind the shape: unsharp masking applied through the layer alpha, so a soft shape can punch up the background detail.',
    {
      amount: ['Amount', 0, 300, 120, '%'],
      bgDetail: ['Detail radius', 1, 40, 6, 'px'],
      fillMix: ['Fill mix', 0, 100, 0, '%'],
      strokeKeep: ['Keep stroke', 0, 100, 100, '%'],
    },
    {
      'Background clarity': { amount: 110, bgDetail: 6 },
      'Punchy backdrop': { amount: 190, bgDetail: 9 },
      'Gentle lift': { amount: 65, bgDetail: 4 },
    }
  ),
  avSharpen: picture(
    'sharpen',
    'Cinematic',
    'Sharpen Image',
    'Focus',
    'Increase local contrast above a detail threshold without adding an outline to the alpha.',
    {
      amount: ['Amount', 0, 300, 112, '%'],
      detail: ['Detail radius', 1, 12, 2, 'px'],
      cutoff: ['Threshold', 0, 64, 3],
    },
    { 'Fine detail': { amount: 85, detail: 1, cutoff: 2 }, Clarity: { amount: 72, detail: 7, cutoff: 8 } }
  ),
  avRays: picture(
    'lightRays',
    'Cinematic',
    'Light rays',
    'Sunrise',
    'Cast shafts of light from bright pixels, using their color and transparency.',
    {
      intensity: ['Intensity', 0, 250, 110, '%'],
      reach: ['Length', 1, 100, 58, '%'],
      bright: ['Luma threshold', 0, 100, 40, '%'],
      ...light,
    },
    {
      'Sun through trees': { intensity: 170, reach: 92, bright: 45, lightX: 25, lightY: 5 },
      Backlit: { intensity: 125, reach: 40, bright: 21, lightX: 50, lightY: 53 },
    }
  ),
  avFlare: picture(
    'lensFlare',
    'Cinematic',
    'Lens flare',
    'Aperture',
    'Add a colored light source, streak, halo and reflections across the lens.',
    {
      intensity: ['Intensity', 0, 200, 86, '%'],
      bloom: ['Scale', 10, 200, 88, '%'],
      tintHue: ['Light hue', 0, 360, 34, '°'],
      ghosts: ['Ghosts', 0, 100, 61, '%'],
      ...light,
    },
    {
      Anamorphic: { intensity: 134, bloom: 105, tintHue: 210, ghosts: 34, lightX: 69, lightY: 40 },
      'Golden hour': { intensity: 97, bloom: 142, tintHue: 29, ghosts: 82, lightX: 30, lightY: 23 },
    }
  ),
  avOutline: picture(
    'outline',
    'Illustration',
    'Outline',
    'Square',
    'Draw a solid outer contour around the alpha of artwork, type or a keyed subject.',
    {
      width: rim,
      ...ink,
    },
    {
      'White sticker': { width: 12, inkSat: 0, inkLight: 100 },
      'Electric blue': { width: 6, inkHue: 203, inkSat: 100, inkLight: 55 },
    }
  ),
  avInnerShadow: picture(
    'innerShadow',
    'Illustration',
    'Inner shadow',
    'Layers2',
    'Shade the inside of a silhouette. Angle sets the direction of the offset.',
    {
      opacity: ['Opacity', 0, 100, 74, '%'],
      distance: ['Distance', 0, 80, 9, 'px'],
      angle,
      feather: ['Feather', 0, 48, 6, 'px'],
      spread: ['Spread', -24, 24, 0, 'px'],
      ...ink,
    },
    {
      'Paper cut': { distance: 12, angle: 60, opacity: 63, feather: 3 },
      Recessed: { distance: 4, angle: 90, opacity: 88, feather: 14, inkHue: 265, inkLight: 5 },
    }
  ),
  avBevel: picture(
    'bevel',
    'Illustration',
    'Bevel Image',
    'Box',
    'Light the inner edges of text and artwork using the alpha as a height map.',
    {
      depth: ['Depth', 0, 200, 93, '%'],
      width: rim,
      angle,
      gloss: ['Gloss', 0, 100, 74, '%'],
    },
    {
      'Soft emboss': { width: 12, depth: 62, angle: 53, gloss: 67 },
      Chisel: { width: 4, depth: 152, angle: 42, gloss: 90 },
    }
  ),
  avHalftone: picture(
    'halftone',
    'Illustration',
    'Halftone',
    'Grid3X3',
    'Print a rotated screen of dots whose size follows local brightness.',
    {
      cell: ['Dot pitch', 2, 52, 10, 'px'],
      angle,
      contrast: ['Contrast', -80, 100, 14, '%'],
      chroma: ['Original color', 0, 100, 36, '%'],
    },
    {
      Newsprint: { cell: 6, angle: 45, contrast: 25, chroma: 0 },
      'Pop print': { cell: 18, angle: 15, contrast: 8, chroma: 90 },
    }
  ),
  avInk: picture(
    'inkEdges',
    'Illustration',
    'Ink edges',
    'PenTool',
    'Trace contrast and silhouette changes in ink. Raise sensitivity to pick up fine detail.',
    {
      amount: ['Ink strength', 0, 100, 94, '%'],
      weight: ['Line width', 1, 10, 2, 'px'],
      sensitivity: ['Sensitivity', 0, 100, 63, '%'],
      ...ink,
    },
    {
      Graphite: { amount: 76, weight: 1, sensitivity: 81, inkSat: 4 },
      'Indigo brush': { amount: 99, weight: 4, sensitivity: 52, inkHue: 248, inkSat: 72, inkLight: 18 },
    }
  ),
  avTwirl: picture(
    'twirl',
    'Distortion',
    'Twirl Image',
    'Tornado',
    'Rotate the center and ease the twist to zero at the edge of the radius.',
    {
      twist: ['Twist', -720, 720, 164, '°'],
      size,
      ...pivot,
    },
    {
      Whirlpool: { twist: 355, size: 80 },
      'Reverse eddy': { twist: -205, size: 33, centerX: 39, centerY: 47 },
    }
  ),
  avBulge: picture(
    'bulge',
    'Distortion',
    'Bulge & pinch',
    'Radius',
    'Magnify the center with positive strength or pinch it with negative strength.',
    {
      strength: ['Strength', -100, 100, 53, '%'],
      size,
      ...pivot,
    },
    { 'Fish eye': { strength: 79, size: 72 }, Pinch: { strength: -76, size: 48 } }
  ),
  avKaleidoscope: picture(
    'kaleidoscope',
    'Distortion',
    'Kaleidoscope',
    'Hexagon',
    'Mirror alternating sectors around a center point to form a radial pattern.',
    {
      sectors: ['Sectors', 2, 24, 6],
      rotate,
      zoom: ['Scale', 30, 300, 110, '%'],
      ...pivot,
    },
    {
      'Snow crystal': { sectors: 6, rotate: 35, zoom: 85 },
      Rosette: { sectors: 11, rotate: 9, zoom: 142, centerX: 44 },
    }
  ),
  avScanlines: picture(
    'scanlines',
    'Distortion',
    'Scanlines',
    'ScanLine',
    'Darken a fine raster of lines. Roll moves the pattern each frame.',
    {
      amount: ['Darkness', 0, 100, 48, '%'],
      pitch: ['Spacing', 2, 32, 5, 'px'],
      duty: ['Thickness', 5, 95, 40, '%'],
      roll: ['Roll', -100, 100, 0, '%/f'],
    },
    {
      'Tube TV': { amount: 38, pitch: 4, duty: 31 },
      'Rolling shutter': { amount: 64, pitch: 13, duty: 56, roll: 8 },
    }
  ),
  avGlitch: picture(
    'glitch',
    'Distortion',
    'Animated glitch',
    'Vibrate',
    'Displace seeded horizontal slices and split their colors. Hold sets the duration of each pattern.',
    {
      amount: ['Displace', 0, 200, 37, 'px'],
      bands: ['Slices', 3, 120, 39],
      chance: ['Breakup', 1, 100, 42, '%'],
      split: ['RGB offset', 0, 50, 8, 'px'],
      seed: ['Seed', 0, 999, 18],
      hold: ['Hold', 1, 24, 2, 'f'],
    },
    {
      'Bad signal': { amount: 19, bands: 79, chance: 24, split: 5, hold: 1 },
      'Data tear': { amount: 81, bands: 28, chance: 52, split: 17, seed: 102, hold: 3 },
    }
  ),
};
export type LensKind = keyof typeof pictureTools;
export type SoundKind = keyof typeof soundTools;
export type StudioKind = LensKind | SoundKind;
export const tools = { ...soundTools, ...pictureTools };
export const isStudio = (k: string): k is StudioKind => Object.hasOwn(tools, k);
export const isLens = (k: string): k is LensKind => Object.hasOwn(pictureTools, k);
export const isSound = (k: string): k is SoundKind => Object.hasOwn(soundTools, k);
const lensKinds = Object.keys(pictureTools) as LensKind[];
const artwork = new Map(lensKinds.map((k) => [pictureTools[k].layer, k]));
export const lensFor = (layer: string) => artwork.get(layer);
export const layerCards: Record<string, [string, string, number, number, number, string, string]> = {};
export const layerDials: Record<string, [string, number, number, number, string]> = {};
for (const k of lensKinds) {
  const { layer, primary, title, icon, group, params } = pictureTools[k];
  const [label, min, max, v] = params[primary];
  layerCards[layer] = [title, label, min, max, v, icon, group];
  for (const [id, [name, a, b, initial, unit]] of Object.entries(params))
    if (id !== primary && id !== 'mix') layerDials[id] = [name, initial, a, b, unit ?? ''];
}
export const groups = Object.fromEntries(Object.entries(tools).map(([k, p]) => [k, p.group])) as Record<
  StudioKind,
  Group
>;
export const programs = Object.fromEntries(Object.entries(tools).map(([k, p]) => [k, p.programs])) as Record<
  StudioKind,
  Programs
>;
