import './style.css';
import { ParleyController } from './appController';
import { mountCompanionUi } from './ui/companion';

const controller = new ParleyController();
mountCompanionUi(controller);
void controller.init();

if (import.meta.env.DEV) {
  void import('./devFeed').then((m) => m.startDevFeed(controller, window.location.search));
}
