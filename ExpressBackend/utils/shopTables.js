// Every table holding a shop's rows, found from the database itself rather than a list kept
// by hand, so a table added by a later migration is covered without anyone remembering to:
// each single-column foreign key to shops(id), as { table, column } (both quoted for SQL).
// Used to delete a shop (adminService.deleteShop) and to export one (exportService.js).
const shopReferences = async (client) => {
  const { rows } = await client.query(
    `SELECT c.conrelid::regclass::text AS "table", quote_ident(a.attname) AS "column"
     FROM pg_constraint c
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'shops'::regclass AND cardinality(c.conkey) = 1
     ORDER BY 1`
  );
  return rows;
};

module.exports = { shopReferences };
