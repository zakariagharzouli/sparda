// A read-only TypeORM QueryBuilder (NestJS RealWorld's findAll) next to a write builder.
const express = require('express');
const { getRepository } = require('typeorm');

const app = express();

app.get('/articles', async (req, res) => {
  const qb = getRepository('Article')
    .createQueryBuilder('article')
    .leftJoinAndSelect('article.author', 'author');
  qb.where('1 = 1');
  qb.andWhere('article.tagList LIKE :tag', { tag: req.query.tag });
  qb.orderBy('article.created', 'DESC');
  const count = await qb.getCount();
  const articles = await qb.getMany();
  res.json({ articles, count });
});

app.get('/articles/count', async (req, res) => {
  const count = await getRepository('Article')
    .createQueryBuilder('article')
    .where('article.published = :p', { p: true })
    .getCount();
  res.json({ count });
});

app.delete('/articles', async (req, res) => {
  await getRepository('Article')
    .createQueryBuilder()
    .delete()
    .where('id = :id', { id: req.query.id })
    .execute();
  res.end();
});

app.listen(3000);
