/* 人物卡取景的单张覆盖（tools/cards_fill.mjs --write 写入；cards_bake.mjs 优先用它，再用 fit.js 自动求解）。
 * 用途：自动求解偏保守、卡窗留空多的卡单张调大并水平居中（制作人 2026-11-21）。只记偏离自动求解的卡；可以手改，改完重跑 cards_bake.mjs。
 * 检查口径：fit.js checkFitSoft（硬关键部位整块可见；剑光、枪口火等效果允许侧边裁掉一部分，中心点要可见）。 */
export const FIT_OVERRIDE = Object.freeze({
 "starGrant": {
  "k": 14.75,
  "ex": 82,
  "ey": 22
 },
 "dustPoke": {
  "k": 13,
  "ex": 59,
  "ey": 8
 },
 "purgeSlash": {
  "k": 13,
  "ex": 40,
  "ey": 48
 },
 "starMark": {
  "k": 13,
  "ex": 91,
  "ey": 8
 },
 "inspire": {
  "k": 13,
  "ex": 104,
  "ey": 24
 },
 "flare": {
  "k": 14.5,
  "ex": 81,
  "ey": 18
 },
 "auroraPierce": {
  "k": 13.25,
  "ex": 81,
  "ey": 14
 },
 "starChase": {
  "k": 13,
  "ex": 68,
  "ey": 20
 },
 "starRing": {
  "k": 13,
  "ex": 73,
  "ey": 24
 },
 "morningOath": {
  "k": 13,
  "ex": 111,
  "ey": 20
 },
 "boomerang": {
  "k": 11.5,
  "ex": 63,
  "ey": 14
 },
 "snapShot": {
  "k": 11.5,
  "ex": 43,
  "ey": 42
 },
 "swordMomentum": {
  "k": 11.5,
  "ex": 107,
  "ey": 28
 },
 "oathCrown": {
  "k": 11.5,
  "ex": 94,
  "ey": 30
 },
 "echoCall": {
  "k": 11.5,
  "ex": 87,
  "ey": 30
 },
 "haloCounter": {
  "k": 11.5,
  "ex": 81,
  "ey": 20
 },
 "breakStar": {
  "k": 11.75,
  "ex": 93,
  "ey": 8
 },
 "chainGuard": {
  "k": 11.5,
  "ex": 102,
  "ey": 30
 }
});
