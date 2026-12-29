import 'dotenv/config';
import { createApp } from './app';
import { env } from './config/env';
import { startEwbJobs } from './modules/eway/eway.service';

createApp().listen(env.port, () => console.log(`DigitRell TMS API on http://localhost:${env.port}`));
startEwbJobs();
