/* 四幕剧本（数据驱动，按"当前这一对"出台词）。全部剧本见 doc/twin-spire/design/剧情演出_v1.md；写法见 ../script.js 文件头。 */
import act1 from './act1.js';
import act2 from './act2.js';
import act3 from './act3.js';
import act4 from './act4.js';

export const STORY = Object.freeze({ 1: act1, 2: act2, 3: act3, 4: act4 });
