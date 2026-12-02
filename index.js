const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const mysql = require('mysql2/promise');

const app = express();
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 24332,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: { rejectUnauthorized: false },
  waitForConnections: true,
  connectionLimit: 5
});

async function inicializarBD() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS productos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nombre VARCHAR(100) NOT NULL,
        categoria VARCHAR(60) NOT NULL,
        precio DECIMAL(10,2) NOT NULL,
        stock INT NOT NULL
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pedidos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        cliente_nombre VARCHAR(120) NOT NULL,
        cliente_direccion VARCHAR(200) NOT NULL,
        cliente_distrito VARCHAR(80) NOT NULL,
        cliente_correo VARCHAR(120) NOT NULL,
        metodo_pago VARCHAR(60) NOT NULL,
        total DECIMAL(10,2) NOT NULL,
        detalle_json TEXT NOT NULL,
        fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const [rows] = await pool.query('SELECT COUNT(*) AS total FROM productos');
    if (rows[0].total === 0) {
      await pool.query(`
        INSERT INTO productos (id, nombre, categoria, precio, stock) VALUES
        (1, 'Cepillo de bambú', 'Higiene', 18.90, 24),
        (2, 'Bolsa reutilizable', 'Bolsas reutilizables', 24.90, 40),
        (3, 'Termo ecológico', 'Termos', 49.90, 18),
        (4, 'Pajilla reutilizable', 'Accesorios', 12.90, 50),
        (5, 'Jabón natural', 'Cuidado del hogar', 16.90, 32),
        (6, 'Botella reutilizable', 'Termos', 34.90, 20)
      `);
    }
    console.log('MySQL Aiven conectado y tablas listas');
  } catch (err) {
    console.error('Error conectando a MySQL Aiven:', err.message);
  }
}

app.get('/', (req, res) => res.json({ servicio: 'EcoMarket API', estado: 'activo', version: '1.0-final' }));
app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/productos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM productos');
    res.json(rows.map(p => ({ ...p, precio: Number(p.precio) })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/pedidos', async (req, res) => {
  const { cliente_nombre, cliente_direccion, cliente_distrito, cliente_correo, metodo_pago, items, total } = req.body;
  if (!cliente_nombre || !items || items.length === 0) {
    return res.status(400).json({ error: 'Datos incompletos del pedido' });
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      'INSERT INTO pedidos (cliente_nombre, cliente_direccion, cliente_distrito, cliente_correo, metodo_pago, total, detalle_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [cliente_nombre, cliente_direccion || 'Sin dirección', cliente_distrito || 'Lima', cliente_correo || 'sin@correo.com', metodo_pago || 'Tarjeta', total, JSON.stringify(items)]
    );
    for (const item of items) {
      await conn.query('UPDATE productos SET stock = GREATEST(stock - ?, 0) WHERE id = ?', [item.cantidad, item.id]);
    }
    await conn.commit();
    res.status(201).json({ mensaje: 'Pedido registrado en MySQL', pedidoId: result.insertId });
  } catch (err) {
    await conn.rollback();
    res.status(500).json({ error: err.message });
  } finally {
    conn.release();
  }
});

const PORT = process.env.PORT || 10000;
app.listen(PORT, () => {
  console.log(`Servidor EcoMarket corriendo en el puerto ${PORT}`);
  inicializarBD();
});
