const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Stock des commandes en mémoire ───
let orders = [];
let orderCounter = 1000;

// ─── Broadcast vers tous les clients connectés ───
function broadcast(data) {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(data));
    }
  });
}

// ─── Formater message WhatsApp ───
function buildWAMessage(order) {
  return `Salam ${order.name} !

Choukran 3la commande dyalek 🙏

📦 *Commande ${order.id}*
━━━━━━━━━━━━━━
🛍️ Produit: ${order.product}
💰 Prix: ${order.price}
📍 Adresse: ${order.address}, ${order.city}
📞 Téléphone: ${order.phone}
━━━━━━━━━━━━━━

Wach katconfirmi la commande?
Jawbni b *OUI* bach nabda ntayar liyk 🚀`;
}

// ─── Webhook Releasit / Shopify ───
app.post('/webhook/order', (req, res) => {
  try {
    const body = req.body;

    // Support Releasit + Shopify format
    const order = {
      id: '#' + (++orderCounter),
      name: body.shipping_address?.name || body.name || body.customer?.first_name + ' ' + body.customer?.last_name || 'Client',
      phone: body.shipping_address?.phone || body.phone || body.customer?.phone || '',
      city: body.shipping_address?.city || body.city || '',
      address: body.shipping_address?.address1 || body.address || '',
      product: formatProduct(body),
      price: formatPrice(body),
      status: 'pending',
      time: new Date().toLocaleTimeString('fr-MA', { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now(),
      waMessage: ''
    };

    order.waMessage = buildWAMessage(order);
    orders.unshift(order);

    // Broadcast nouvelle commande
    broadcast({ type: 'new_order', order });

    console.log(`✅ Commande reçue: ${order.id} - ${order.name}`);
    res.json({ success: true, order_id: order.id });
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).json({ error: err.message });
  }
});

function formatProduct(body) {
  // Shopify format
  if (body.line_items && body.line_items.length > 0) {
    return body.line_items.map(item =>
      `${item.quantity}x ${item.name}`
    ).join(', ');
  }
  // Releasit format
  if (body.items) {
    return body.items.map(item =>
      `${item.quantity}x ${item.title || item.name}`
    ).join(', ');
  }
  return body.product || 'Produit';
}

function formatPrice(body) {
  const total = body.total_price || body.price || body.total || 0;
  return parseFloat(total).toFixed(2) + ' dh';
}

// ─── API: récupérer toutes les commandes ───
app.get('/api/orders', (req, res) => {
  res.json(orders);
});

// ─── API: changer statut commande ───
app.patch('/api/orders/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  const order = orders.find(o => o.id === id);
  if (!order) return res.status(404).json({ error: 'Not found' });
  order.status = status;
  broadcast({ type: 'order_updated', order });
  res.json({ success: true, order });
});

// ─── Test endpoint (pour tester sans Shopify) ───
app.post('/test/order', (req, res) => {
  const testData = {
    name: req.body.name || 'Test Client',
    phone: req.body.phone || '0612345678',
    city: req.body.city || 'Casablanca',
    shipping_address: {
      name: req.body.name || 'Test Client',
      phone: req.body.phone || '0612345678',
      city: req.body.city || 'Casablanca',
      address1: req.body.address || 'Hay Hassani, Rue 14'
    },
    line_items: [{ quantity: 1, name: req.body.product || 'Sweat Noir (M)' }],
    total_price: req.body.price || '199.00'
  };

  req.body = testData;

  // Réutiliser le webhook handler
  const mockRes = {
    json: (data) => res.json({ success: true, message: 'Commande test créée', ...data })
  };

  // Simulate webhook
  const order = {
    id: '#' + (++orderCounter),
    name: testData.shipping_address.name,
    phone: testData.shipping_address.phone,
    city: testData.shipping_address.city,
    address: testData.shipping_address.address1,
    product: `1x ${testData.line_items[0].name}`,
    price: testData.total_price + ' dh',
    status: 'pending',
    time: new Date().toLocaleTimeString('fr-MA', { hour: '2-digit', minute: '2-digit' }),
    timestamp: Date.now()
  };
  order.waMessage = buildWAMessage(order);
  orders.unshift(order);
  broadcast({ type: 'new_order', order });
  res.json({ success: true, order_id: order.id });
});

// ─── WebSocket connection ───
wss.on('connection', (ws) => {
  console.log('Dashboard connecté');
  ws.send(JSON.stringify({ type: 'init', orders }));

  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      if (data.type === 'update_status') {
        const order = orders.find(o => o.id === data.id);
        if (order) {
          order.status = data.status;
          broadcast({ type: 'order_updated', order });
        }
      }
    } catch (e) {}
  });

  ws.on('close', () => console.log('Dashboard déconnecté'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🚀 COD Dashboard server running on port ${PORT}`);
  console.log(`📊 Dashboard: http://localhost:${PORT}`);
  console.log(`🔗 Webhook URL: http://localhost:${PORT}/webhook/order`);
  console.log(`🧪 Test: POST http://localhost:${PORT}/test/order\n`);
});
