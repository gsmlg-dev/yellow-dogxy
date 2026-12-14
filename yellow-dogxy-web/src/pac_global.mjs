import 'yellow-dogxy-pac/browser-flag';
import pac from 'yellow-dogxy-pac';

globalThis.YellowDogxyPac = pac.Profiles ? pac : pac.default;
