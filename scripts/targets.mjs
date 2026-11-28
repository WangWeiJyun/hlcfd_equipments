// 個人 Gmail 擁有的 Apps Script 環境。DEV 載入模擬資料；PROD 從空白開始，存放實際使用的資料。
// DEV 的部署說明須維持原名稱，發布工具才能沿用既有網址。
export const targets = {
  DEV: { environment: 'DEV', dir: '.personal-dev', title: 'FireEquipmentManagement DEV', label: '私人 DEV',
    signIn: 'FEM DEV Google 登入', web: 'FEM DEV 教官分隊試用', secret: 'FEM_DEV_DEPLOY' },
  PROD: { environment: 'PROD', dir: '.personal-prod', title: 'FireEquipmentManagement PROD', label: '私人正式版',
    signIn: 'FEM PROD Google 登入', web: 'FEM PROD 正式版', secret: 'FEM_PROD_DEPLOY' }
};

export function targetFrom(argv) {
  return { target: argv.includes('--prod') ? targets.PROD : targets.DEV, args: argv.filter(value => value !== '--prod') };
}
