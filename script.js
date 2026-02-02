// Placeholder SVG для демонстрации
const createPlaceholder = (text) => {
    const svg = `<svg width="1000" height="1333" xmlns="http://www.w3.org/2000/svg">
        <defs>
            <linearGradient id="grad${text.replace(/\s/g, '')}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" style="stop-color:#8B0000;stop-opacity:1" />
                <stop offset="100%" style="stop-color:#5C0000;stop-opacity:1" />
            </linearGradient>
        </defs>
        <rect width="1000" height="1333" fill="url(#grad${text.replace(/\s/g, '')})"/>
        <text x="500" y="650" font-family="Arial, sans-serif" font-size="50" font-weight="bold" fill="white" text-anchor="middle">FLEEXSTORE</text>
        <text x="500" y="720" font-family="Arial, sans-serif" font-size="35" fill="rgba(255,255,255,0.9)" text-anchor="middle">${text}</text>
    </svg>`;
    return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
};

// Состояние приложения
let products = { jeans: [], zipHoodie: [] };
let cart = [];
let currentProduct = null;
let isAdmin = false;
let salesData = [];

// СКРЫТЫЙ ПАРОЛЬ АДМИНА (хеш SHA-256 от "admin123")
const ADMIN_PASSWORD_HASH = "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9";

// Функция хеширования пароля
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex;
}

// ============================================================
// SUPABASE ИНТЕГРАЦИЯ
// ============================================================

// Проверка доступности Supabase
function waitForSupabase() {
    return new Promise((resolve) => {
        const checkSupabase = setInterval(() => {
            if (window.supabase) {
                clearInterval(checkSupabase);
                resolve();
            }
        }, 100);
    });
}

// Сохранение товаров в Supabase
async function saveProductsToSupabase() {
    try {
        await waitForSupabase();
        
        // Удаляем все старые товары
        await window.supabase
            .from('products')
            .delete()
            .neq('id', 0);  // удаляем все записи
        
        // Добавляем товары Jeans
        for (const product of products.jeans) {
            const { error } = await window.supabase
                .from('products')
                .insert([{
                    product_id: product.id,
                    name: product.name,
                    price: product.price,
                    category: 'jeans',
                    images: product.images
                }]);
            
            if (error) throw error;
        }
        
        // Добавляем товары Zip-Hoodie
        for (const product of products.zipHoodie) {
            const { error } = await window.supabase
                .from('products')
                .insert([{
                    product_id: product.id,
                    name: product.name,
                    price: product.price,
                    category: 'zip-hoodie',
                    images: product.images
                }]);
            
            if (error) throw error;
        }
        
        console.log('✅ Товары сохранены в Supabase');
        console.log('📦 Сохранено:', products);
    } catch (error) {
        console.error('❌ ОШИБКА сохранения в Supabase:', error);
        alert('Ошибка сохранения данных: ' + error.message);
    }
}

// Загрузка товаров из Supabase
async function loadProductsFromSupabase() {
    try {
        await waitForSupabase();
        
        const { data, error } = await window.supabase
            .from('products')
            .select('*');
        
        if (error) throw error;
        
        if (data && data.length > 0) {
            products.jeans = [];
            products.zipHoodie = [];
            
            data.forEach(item => {
                const product = {
                    id: item.product_id,
                    name: item.name,
                    price: item.price,
                    category: item.category,
                    images: item.images
                };
                
                if (item.category === 'jeans') {
                    products.jeans.push(product);
                } else if (item.category === 'zip-hoodie') {
                    products.zipHoodie.push(product);
                }
            });
            
            console.log('✅ Товары загружены из Supabase');
            console.log('📦 Загружено:', products);
        } else {
            console.log('📦 Supabase пусто, инициализация...');
            products.jeans = [];
            products.zipHoodie = [];
        }
    } catch (error) {
        console.error('❌ Ошибка загрузки из Supabase:', error);
        products.jeans = [];
        products.zipHoodie = [];
    }
}

// Реал-тайм подписка на изменения товаров
async function subscribeToProducts() {
    try {
        await waitForSupabase();
        
        window.supabase
            .channel('products-changes')
            .on('postgres_changes', 
                { event: '*', schema: 'public', table: 'products' },
                async (payload) => {
                    console.log('🔄 Товары обновлены в реальном времени');
                    await loadProductsFromSupabase();
                    initializeProducts();
                    if (isAdmin) {
                        updateAdminPanel();
                    }
                }
            )
            .subscribe();
        
        console.log('✅ Подписка на обновления товаров активна');
    } catch (error) {
        console.error('Ошибка подписки:', error);
    }
}

// Загрузка изображения в Supabase Storage
async function uploadImageToSupabase(file, productId, imageIndex) {
    try {
        await waitForSupabase();
        
        console.log(`📤 Загрузка изображения ${imageIndex}...`);
        console.log('   - Имя файла:', file.name);
        console.log('   - Размер:', (file.size / 1024 / 1024).toFixed(2), 'MB');
        console.log('   - Тип:', file.type);
        
        const timestamp = Date.now();
        const fileExt = file.name.split('.').pop();
        const fileName = `${productId}_${imageIndex}_${timestamp}.${fileExt}`;
        const filePath = `products/${fileName}`;
        
        console.log('   - Путь в Storage:', filePath);
        console.log('   - Начало загрузки...');
        
        // Загружаем файл в Supabase Storage
        const { data, error } = await window.supabase.storage
            .from('product-images')
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false
            });
        
        if (error) throw error;
        
        console.log('   - Загружено в Storage ✓');
        
        // Получаем публичный URL
        const { data: urlData } = window.supabase.storage
            .from('product-images')
            .getPublicUrl(filePath);
        
        const downloadURL = urlData.publicUrl;
        console.log(`   - URL получен ✓`);
        console.log(`   - ${downloadURL.substring(0, 80)}...`);
        
        return downloadURL;
    } catch (error) {
        console.error(`❌ Ошибка загрузки изображения ${imageIndex}:`, error);
        
        if (error.message.includes('already exists')) {
            throw new Error(`Изображение ${imageIndex} уже существует. Попробуйте еще раз.`);
        } else if (error.message.includes('not allowed')) {
            throw new Error(`Нет прав для загрузки изображения ${imageIndex}. Проверьте политики Storage в Supabase!`);
        }
        
        throw new Error(`Ошибка загрузки изображения ${imageIndex}: ${error.message}`);
    }
}

// Сохранение корзины в localStorage (личная)
function saveCartToLocalStorage() {
    try {
        localStorage.setItem('fleexstore_cart', JSON.stringify(cart));
        console.log('✅ Корзина сохранена локально');
    } catch (error) {
        console.error('Ошибка сохранения корзины:', error);
    }
}

// Загрузка корзины из localStorage
function loadCartFromLocalStorage() {
    try {
        const savedCart = localStorage.getItem('fleexstore_cart');
        if (savedCart) {
            cart = JSON.parse(savedCart);
            updateCartUI();
            console.log('✅ Корзина загружена');
        }
    } catch (error) {
        console.log('Корзина пуста');
        cart = [];
    }
}

// Сохранение продаж в Supabase
async function saveSalesData() {
    try {
        await waitForSupabase();
        
        // Просто добавляем новые продажи без удаления старых
        const latestSale = salesData[salesData.length - 1];
        if (latestSale) {
            const { error } = await window.supabase
                .from('sales')
                .insert([{
                    full_name: latestSale.fullName,
                    telegram: latestSale.telegram,
                    phone: latestSale.phone,
                    measurements: latestSale.measurements,
                    items: latestSale.items,
                    total: latestSale.total,
                    sale_date: latestSale.date
                }]);
            
            if (error) throw error;
        }
        
        console.log('✅ Продажи сохранены в Supabase');
    } catch (error) {
        console.error('Ошибка сохранения продаж:', error);
    }
}

// Загрузка продаж из Supabase
async function loadSalesData() {
    try {
        await waitForSupabase();
        
        const { data, error } = await window.supabase
            .from('sales')
            .select('*')
            .order('sale_date', { ascending: false });
        
        if (error) throw error;
        
        if (data && data.length > 0) {
            salesData = data.map(item => ({
                fullName: item.full_name,
                telegram: item.telegram,
                phone: item.phone,
                measurements: item.measurements,
                items: item.items,
                total: item.total,
                date: item.sale_date
            }));
            
            console.log('✅ Продажи загружены из Supabase');
        }
    } catch (error) {
        console.error('Ошибка загрузки продаж:', error);
        salesData = [];
    }
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================

async function init() {
    console.log('🚀 Инициализация приложения...');
    
    // Загружаем данные из Supabase
    await loadProductsFromSupabase();
    await loadSalesData();
    
    // Подписываемся на обновления в реальном времени
    await subscribeToProducts();
    
    // Инициализируем товары и корзину
    initializeProducts();
    loadCartFromLocalStorage();
    
    console.log('✅ Приложение готово');
}

// ============================================================
// UI ФУНКЦИИ
// ============================================================

function initializeProducts() {
    renderJeans();
    renderZipHoodie();
}

function renderJeans() {
    const jeansGrid = document.getElementById('jeansGrid');
    
    if (products.jeans.length === 0) {
        jeansGrid.innerHTML = '<p style="color: var(--gray-text); text-align: center; padding: 40px;">Товары скоро появятся...</p>';
        return;
    }
    
    jeansGrid.innerHTML = products.jeans.map(product => `
        <div class="product-card" onclick="openProductModal(${product.id}, 'jeans')">
            <img src="${product.images[0]}" alt="${product.name}" class="product-image" onerror="this.src='${createPlaceholder(product.name)}'">
            <div class="product-card-info">
                <h3 class="product-name">${product.name}</h3>
                <p class="product-card-price">${product.price}₽</p>
            </div>
        </div>
    `).join('');
}

function renderZipHoodie() {
    const zipHoodieGrid = document.getElementById('zipHoodieGrid');
    
    if (products.zipHoodie.length === 0) {
        zipHoodieGrid.innerHTML = '<p style="color: var(--gray-text); text-align: center; padding: 40px;">Товары скоро появятся...</p>';
        return;
    }
    
    zipHoodieGrid.innerHTML = products.zipHoodie.map(product => `
        <div class="product-card" onclick="openProductModal(${product.id}, 'zip-hoodie')">
            <img src="${product.images[0]}" alt="${product.name}" class="product-image" onerror="this.src='${createPlaceholder(product.name)}'">
            <div class="product-card-info">
                <h3 class="product-name">${product.name}</h3>
                <p class="product-card-price">${product.price}₽</p>
            </div>
        </div>
    `).join('');
}

function openProductModal(productId, category) {
    const productsList = category === 'jeans' ? products.jeans : products.zipHoodie;
    const product = productsList.find(p => p.id === productId);
    
    if (!product) return;
    
    currentProduct = product;
    
    const modal = document.getElementById('productModal');
    const mainImage = document.getElementById('modalMainImage');
    const thumbsContainer = document.getElementById('galleryThumbs');
    const productName = document.getElementById('modalProductName');
    const productPrice = document.getElementById('modalProductPrice');
    
    mainImage.src = product.images[0];
    mainImage.onerror = () => mainImage.src = createPlaceholder(product.name);
    productName.textContent = product.name;
    productPrice.textContent = `${product.price}₽`;
    
    thumbsContainer.innerHTML = product.images.map((img, index) => `
        <div class="gallery-thumb ${index === 0 ? 'active' : ''}" onclick="changeMainImage('${img}', ${index})">
            <img src="${img}" alt="${product.name}" onerror="this.src='${createPlaceholder(product.name)}'">
        </div>
    `).join('');
    
    modal.classList.add('active');
}

function changeMainImage(imgSrc, index) {
    const mainImage = document.getElementById('modalMainImage');
    mainImage.src = imgSrc;
    
    document.querySelectorAll('.gallery-thumb').forEach((thumb, i) => {
        thumb.classList.toggle('active', i === index);
    });
}

function addToCart() {
    if (!currentProduct) return;
    
    const existingItem = cart.find(item => item.id === currentProduct.id);
    
    if (existingItem) {
        showNotification('❌ Товар уже в корзине!');
        return;
    }
    
    cart.push(currentProduct);
    saveCartToLocalStorage();
    updateCartUI();
    showNotification('✅ Добавлено в корзину!');
    
    document.getElementById('productModal').classList.remove('active');
}

function updateCartUI() {
    const cartCount = document.getElementById('cartCount');
    const cartItems = document.getElementById('cartItems');
    const cartTotal = document.getElementById('cartTotal');
    
    cartCount.textContent = cart.length;
    
    if (cart.length === 0) {
        cartItems.innerHTML = '<p style="color: var(--gray-text); text-align: center; padding: 40px;">Корзина пуста</p>';
        cartTotal.textContent = '0₽';
        return;
    }
    
    cartItems.innerHTML = cart.map(item => `
        <div class="cart-item">
            <img src="${item.images[0]}" alt="${item.name}" class="cart-item-image" onerror="this.src='${createPlaceholder(item.name)}'">
            <div class="cart-item-info">
                <h4 class="cart-item-name">${item.name}</h4>
                <p class="cart-item-price">${item.price}₽</p>
            </div>
            <button class="cart-item-remove" onclick="removeFromCart(${item.id})">×</button>
        </div>
    `).join('');
    
    const total = cart.reduce((sum, item) => sum + item.price, 0);
    cartTotal.textContent = `${total}₽`;
}

function removeFromCart(productId) {
    cart = cart.filter(item => item.id !== productId);
    saveCartToLocalStorage();
    updateCartUI();
    showNotification('🗑️ Удалено из корзины');
}

function openCheckout() {
    if (cart.length === 0) {
        showNotification('❌ Корзина пуста!');
        return;
    }
    
    document.getElementById('cartModal').classList.remove('active');
    document.getElementById('checkoutModal').classList.add('active');
}

async function processOrder(e) {
    e.preventDefault();
    
    const formData = new FormData(e.target);
    const orderData = {
        fullName: formData.get('fullName'),
        telegram: formData.get('telegram'),
        phone: formData.get('phone'),
        measurements: formData.get('measurements'),
        items: cart,
        total: cart.reduce((sum, item) => sum + item.price, 0),
        date: new Date().toISOString()
    };
    
    salesData.push(orderData);
    await saveSalesData();
    
    // Формируем сообщение для Telegram
    const message = `
🛍️ НОВЫЙ ЗАКАЗ!

👤 Имя: ${orderData.fullName}
📱 Telegram: ${orderData.telegram}
📞 Телефон: ${orderData.phone}
📏 Замеры: ${orderData.measurements}

🛒 Товары:
${cart.map(item => `• ${item.name} - ${item.price}₽`).join('\n')}

💰 Итого: ${orderData.total}₽
    `.trim();
    
    const telegramUrl = `https://t.me/flex_sn?text=${encodeURIComponent(message)}`;
    window.open(telegramUrl, '_blank');
    
    cart = [];
    saveCartToLocalStorage();
    updateCartUI();
    
    document.getElementById('checkoutModal').classList.remove('active');
    showNotification('✅ Заказ отправлен!');
    e.target.reset();
}

// ============================================================
// ПОИСК
// ============================================================

function searchProducts(query) {
    const searchResults = document.getElementById('searchResults');
    
    if (!query.trim()) {
        searchResults.innerHTML = '';
        return;
    }
    
    const allProducts = [...products.jeans, ...products.zipHoodie];
    const results = allProducts.filter(p => 
        p.name.toLowerCase().includes(query.toLowerCase())
    );
    
    if (results.length === 0) {
        searchResults.innerHTML = '<p style="color: var(--gray-text); padding: 20px; text-align: center;">Ничего не найдено</p>';
        return;
    }
    
    searchResults.innerHTML = results.map(product => `
        <div class="cart-item" onclick="openProductModal(${product.id}, '${product.category}')" style="cursor: pointer;">
            <img src="${product.images[0]}" alt="${product.name}" class="cart-item-image" onerror="this.src='${createPlaceholder(product.name)}'">
            <div class="cart-item-info">
                <h4 class="cart-item-name">${product.name}</h4>
                <p class="cart-item-price">${product.price}₽</p>
            </div>
        </div>
    `).join('');
}

// ============================================================
// АДМИН ПАНЕЛЬ
// ============================================================

async function openAdminPanel() {
    const password = prompt('Введите пароль администратора:');
    if (!password) return;
    
    const hashedPassword = await hashPassword(password);
    
    if (hashedPassword !== ADMIN_PASSWORD_HASH) {
        alert('❌ Неверный пароль!');
        return;
    }
    
    isAdmin = true;
    document.getElementById('adminPanel').classList.add('active');
    updateAdminPanel();
    showNotification('✅ Вход выполнен');
}

function openProductAddModal() {
    const productAddModal = document.getElementById('productAddModal');
    productAddModal.style.display = 'flex';
}

async function addNewProduct(e) {
    e.preventDefault();
    
    try {
        const formData = new FormData(e.target);
        const productName = formData.get('productName');
        const productPrice = parseInt(formData.get('productPrice'));
        const productCategory = formData.get('productCategory');
        const image1 = formData.get('productImage1');
        const image2 = formData.get('productImage2');
        const image3 = formData.get('productImage3');
        
        if (!image1 || !image2 || !image3) {
            alert('Загрузите все 3 изображения!');
            return;
        }
        
        showNotification('⏳ Загрузка изображений...');
        
        const productId = Date.now();
        
        console.log('📤 Начало загрузки товара:', productName);
        
        const imageUrl1 = await uploadImageToSupabase(image1, productId, 1);
        const imageUrl2 = await uploadImageToSupabase(image2, productId, 2);
        const imageUrl3 = await uploadImageToSupabase(image3, productId, 3);
        
        console.log('✅ Все изображения загружены');
        
        const newProduct = {
            id: productId,
            name: productName,
            price: productPrice,
            category: productCategory,
            images: [imageUrl1, imageUrl2, imageUrl3]
        };
        
        if (productCategory === 'jeans') {
            products.jeans.push(newProduct);
        } else if (productCategory === 'zip-hoodie') {
            products.zipHoodie.push(newProduct);
        }
        
        await saveProductsToSupabase();
        
        closeProductAddModal();
        showNotification('✅ Товар добавлен!');
        
        console.log('✅ Товар успешно добавлен:', newProduct);
        
    } catch (error) {
        console.error('❌ Ошибка добавления товара:', error);
        
        let errorMessage = '❌ Ошибка добавления товара!\n\n';
        errorMessage += error.message + '\n\n';
        
        if (error.message.includes('Storage')) {
            errorMessage += 'Проверьте настройки Storage в Supabase Dashboard:\n';
            errorMessage += '1. Storage > Policies\n';
            errorMessage += '2. Создайте политику для публичной загрузки';
        }
        
        alert(errorMessage);
    }
}

function closeProductAddModal() {
    const productAddModal = document.getElementById('productAddModal');
    productAddModal.style.display = 'none';
    document.getElementById('addProductForm').reset();
}

async function deleteProduct(productId, category) {
    if (!confirm('Вы уверены, что хотите удалить этот товар?')) return;
    
    console.log('🗑️ Удаление товара:', productId, category);
    
    if (category === 'jeans') {
        products.jeans = products.jeans.filter(p => p.id !== productId);
    } else if (category === 'zip-hoodie') {
        products.zipHoodie = products.zipHoodie.filter(p => p.id !== productId);
    }
    
    await saveProductsToSupabase();
    
    showNotification('✅ Товар удален!');
    console.log('✅ Товар удален и изменения сохранены в Supabase');
}

function updateAdminPanel() {
    const statsContainer = document.getElementById('salesStats');
    const productsContainer = document.getElementById('adminProductsList');
    
    // Статистика продаж
    const totalSales = salesData.reduce((sum, sale) => sum + sale.total, 0);
    const totalOrders = salesData.length;
    
    statsContainer.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin-bottom: 20px;">
            <div style="background: var(--black); padding: 20px; border-radius: 12px;">
                <h4 style="color: var(--gray-text); margin-bottom: 10px;">Всего заказов</h4>
                <p style="font-size: 32px; font-family: 'Bebas Neue', cursive; color: var(--primary-red);">${totalOrders}</p>
            </div>
            <div style="background: var(--black); padding: 20px; border-radius: 12px;">
                <h4 style="color: var(--gray-text); margin-bottom: 10px;">Общая сумма</h4>
                <p style="font-size: 32px; font-family: 'Bebas Neue', cursive; color: var(--primary-red);">${totalSales.toLocaleString('ru-RU')}₽</p>
            </div>
            <div style="background: var(--black); padding: 20px; border-radius: 12px;">
                <h4 style="color: var(--gray-text); margin-bottom: 10px;">Всего товаров</h4>
                <p style="font-size: 32px; font-family: 'Bebas Neue', cursive; color: var(--primary-red);">${products.jeans.length + products.zipHoodie.length}</p>
            </div>
        </div>
        <div style="max-height: 400px; overflow-y: auto;">
            ${salesData.length > 0 ? salesData.map(sale => `
                <div style="background: var(--black); padding: 15px; border-radius: 8px; margin-bottom: 10px;">
                    <p><strong>${sale.fullName}</strong> - ${sale.total}₽</p>
                    <p style="font-size: 12px; color: var(--gray-text);">${new Date(sale.date).toLocaleString('ru-RU')}</p>
                </div>
            `).join('') : '<p style="color: var(--gray-text); padding: 20px;">Нет продаж</p>'}
        </div>
    `;
    
    // Список товаров
    const allProducts = [...products.jeans, ...products.zipHoodie];
    productsContainer.innerHTML = allProducts.length > 0 ? allProducts.map(p => `
        <div style="background: var(--black); padding: 15px; border-radius: 8px; margin-bottom: 10px; display: flex; justify-content: space-between; align-items: center;">
            <div style="display: flex; align-items: center; gap: 15px;">
                <img src="${p.images[0]}" alt="${p.name}" style="width: 60px; height: 60px; object-fit: cover; border-radius: 8px;" onerror="this.src='${createPlaceholder(p.name)}'">
                <div>
                    <p><strong>${p.name}</strong></p>
                    <p style="color: var(--primary-red);">${p.price}₽</p>
                    <p style="font-size: 12px; color: var(--gray-text);">${p.category === 'jeans' ? 'Jeans' : 'Zip-Hoodie'}</p>
                </div>
            </div>
            <button onclick="deleteProduct(${p.id}, '${p.category}')" style="background: var(--primary-red); border: none; color: white; padding: 8px 16px; border-radius: 6px; cursor: pointer;">Удалить</button>
        </div>
    `).join('') : '<p style="color: var(--gray-text); padding: 20px;">Нет товаров. Добавьте первый товар через кнопку выше!</p>';
}

// ============================================================
// EVENT LISTENERS
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
    // Кнопки модалов
    document.getElementById('searchBtn').addEventListener('click', () => {
        document.getElementById('searchModal').classList.add('active');
    });
    
    document.getElementById('cartBtn').addEventListener('click', () => {
        document.getElementById('cartModal').classList.add('active');
    });
    
    document.getElementById('closeSearch').addEventListener('click', () => {
        document.getElementById('searchModal').classList.remove('active');
    });
    
    document.getElementById('closeCart').addEventListener('click', () => {
        document.getElementById('cartModal').classList.remove('active');
    });
    
    document.getElementById('closeProduct').addEventListener('click', () => {
        document.getElementById('productModal').classList.remove('active');
    });
    
    document.getElementById('closeCheckout').addEventListener('click', () => {
        document.getElementById('checkoutModal').classList.remove('active');
    });
    
    // Поиск
    document.getElementById('searchInput').addEventListener('input', (e) => {
        searchProducts(e.target.value);
    });
    
    // Размеры
    document.getElementById('sizeInfoBtn').addEventListener('click', () => {
        document.getElementById('sizeInfoText').classList.toggle('active');
    });
    
    // Корзина
    document.getElementById('addToCartBtn').addEventListener('click', addToCart);
    document.getElementById('checkoutBtn').addEventListener('click', openCheckout);
    document.getElementById('orderForm').addEventListener('submit', processOrder);
    
    // Админ панель
    document.getElementById('adminLoginBtn').addEventListener('click', openAdminPanel);
    document.getElementById('closeAdmin').addEventListener('click', () => {
        document.getElementById('adminPanel').classList.remove('active');
    });
    document.getElementById('addProductBtn').addEventListener('click', openProductAddModal);
    document.getElementById('closeProductAdd').addEventListener('click', closeProductAddModal);
    document.getElementById('addProductForm').addEventListener('submit', addNewProduct);
    
    // Закрытие модалов по клику вне них
    document.querySelectorAll('.search-modal, .cart-modal, .product-modal, .checkout-modal').forEach(modal => {
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.classList.remove('active');
            }
        });
    });
    
    // Инициализация
    init();
});

// Уведомления
function showNotification(message) {
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
        position: fixed;
        top: 100px;
        right: 20px;
        background: var(--primary-red);
        color: white;
        padding: 15px 25px;
        border-radius: 12px;
        z-index: 10000;
        font-weight: 600;
        box-shadow: 0 10px 30px rgba(139, 0, 0, 0.5);
        animation: slideIn 0.3s ease;
    `;
    
    document.body.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// Функция для очистки всех данных Supabase (используйте в консоли браузера)
async function clearAllSupabaseData() {
    if (confirm('Вы уверены? Это удалит ВСЕ товары и заказы из Supabase!')) {
        try {
            await waitForSupabase();
            
            // Удаляем все товары
            await window.supabase
                .from('products')
                .delete()
                .neq('id', 0);
            
            // Удаляем все продажи
            await window.supabase
                .from('sales')
                .delete()
                .neq('id', 0);
            
            localStorage.removeItem('fleexstore_cart');
            
            console.log('🗑️ Все данные удалены из Supabase');
            location.reload();
        } catch (error) {
            console.error('Ошибка очистки:', error);
        }
    }
}

// Функция для проверки состояния Supabase (для отладки)
async function checkSupabaseData() {
    console.log('=== ПРОВЕРКА SUPABASE ===');
    try {
        await waitForSupabase();
        
        const { data: productsData } = await window.supabase
            .from('products')
            .select('*');
        
        const { data: salesData } = await window.supabase
            .from('sales')
            .select('*');
        
        console.log('Supabase подключен:', !!window.supabase);
        console.log('Товары в БД:', productsData?.length || 0);
        console.log('Продажи в БД:', salesData?.length || 0);
        console.log('Данные товаров:', productsData);
        
    } catch (error) {
        console.error('Ошибка проверки:', error);
    }
    
    console.log('Текущие products в памяти:', products);
    console.log('Jeans:', products.jeans.length, 'товаров');
    console.log('Zip-Hoodie:', products.zipHoodie.length, 'товаров');
}

// Добавляем анимации
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from {
            transform: translateX(100%);
            opacity: 0;
        }
        to {
            transform: translateX(0);
            opacity: 1;
        }
    }
    
    @keyframes slideOut {
        from {
            transform: translateX(0);
            opacity: 1;
        }
        to {
            transform: translateX(100%);
            opacity: 0;
        }
    }
`;
document.head.appendChild(style);

// Глобальные функции
window.openProductModal = openProductModal;
window.changeMainImage = changeMainImage;
window.removeFromCart = removeFromCart;
window.deleteProduct = deleteProduct;
window.clearAllSupabaseData = clearAllSupabaseData;
window.checkSupabaseData = checkSupabaseData;

console.log('📚 Доступные команды в консоли:');
console.log('  - checkSupabaseData() - проверить состояние Supabase');
console.log('  - clearAllSupabaseData() - очистить все данные из Supabase');
