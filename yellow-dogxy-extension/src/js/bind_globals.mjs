import 'yellow-dogxy-pac/browser-flag';
import pac from 'yellow-dogxy-pac';
import target from 'yellow-dogxy-target';
import extension from '../../index.js';

globalThis.YellowDogxyPac = pac.Profiles ? pac : pac.default;
globalThis.YellowDogxyTarget = target.Options ? target : target.default;
globalThis.YellowDogxyTargetChromium = extension.proxy ? extension : extension.default;
