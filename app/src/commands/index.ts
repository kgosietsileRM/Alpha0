/** Register once per module load, independently of React mounts and StrictMode. */
import './project';
import './playback';
import './layers';
import './animation';
import './effects';
import './extensions';
import './nodes';

import '@/space/commands';
import '@/space/actions';

import '@/space/GraphSetup';

import '@/flat/drawActions';
import '@/timeline/Extend';
import '@/flat/rigActions';
import '@/flat/assetActions';

import '@/ink/commands';
import '@/art/commands';
