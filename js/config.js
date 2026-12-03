/* Deployment configuration.

   页面和接口都走 tree-me.pages.dev（Pages Function 代理到 Worker），
   所以 shareApi 留空 = 同源，手机只需要连 pages.dev 一个域名。
*/
window.TREE_ME_CONFIG = {
  shareApi: '',
  publicPath: './view.html',
  author: {
    name: '我是DJ哇咔咔',
    url: 'https://mp.weixin.qq.com/s/ko7Ay2gG8640djt7_GtVpw',
    avatar: './assets/author.jpg',   // 分享页左上角头像
    tip: 'https://mp.weixin.qq.com/s/ko7Ay2gG8640djt7_GtVpw',   // 「为作者打赏」点这里
    github: 'https://github.com/Carlos-Iverson/Christmas-tree-but-it-is-your-friend',
  },
};
