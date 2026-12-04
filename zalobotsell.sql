/*M!999999\- enable the sandbox mode */ 
-- MariaDB dump 10.19  Distrib 10.11.16-MariaDB, for Win64 (AMD64)
--
-- Host: localhost    Database: zalobotsell
-- ------------------------------------------------------
-- Server version	10.11.16-MariaDB

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `admins`
--

DROP TABLE IF EXISTS `admins`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `admins` (
  `uid` varchar(32) NOT NULL,
  `name` varchar(100) NOT NULL DEFAULT '',
  `added_by` varchar(32) NOT NULL,
  `created_at` bigint(20) NOT NULL,
  PRIMARY KEY (`uid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `admins`
--

LOCK TABLES `admins` WRITE;
/*!40000 ALTER TABLE `admins` DISABLE KEYS */;
INSERT INTO `admins` VALUES
('2000000002','','1000000001',1795163971902),
('8135904163720596028','Nguyễn Phi Hoàng','7902154501735208318',1795098139174);
/*!40000 ALTER TABLE `admins` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `orders`
--

DROP TABLE IF EXISTS `orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `orders` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `uid` varchar(32) NOT NULL,
  `product_id` int(11) NOT NULL,
  `quantity` int(11) NOT NULL,
  `total` bigint(20) NOT NULL,
  `created_at` bigint(20) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `uid` (`uid`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=13 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `orders`
--

LOCK TABLES `orders` WRITE;
/*!40000 ALTER TABLE `orders` DISABLE KEYS */;
INSERT INTO `orders` VALUES
(2,'4000000004',1,1,30000,1795163970798),
(3,'3000000003',1,1,30000,1795163970830),
(7,'3000000003',1,1,30000,1795163972322),
(12,'3000000003',1,1,30000,1795163973269);
/*!40000 ALTER TABLE `orders` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `pending_orders`
--

DROP TABLE IF EXISTS `pending_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `pending_orders` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `uid` varchar(32) NOT NULL,
  `name` varchar(100) NOT NULL DEFAULT '',
  `product_id` int(11) NOT NULL,
  `quantity` int(11) NOT NULL,
  `amount` bigint(20) NOT NULL,
  `thread_id` varchar(32) NOT NULL,
  `thread_type` tinyint(4) NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'pending',
  `order_id` bigint(20) DEFAULT NULL,
  `created_at` bigint(20) NOT NULL,
  `expires_at` bigint(20) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `status` (`status`,`expires_at`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `pending_orders`
--

LOCK TABLES `pending_orders` WRITE;
/*!40000 ALTER TABLE `pending_orders` DISABLE KEYS */;
INSERT INTO `pending_orders` VALUES
(1,'3000000003','Khach3',1,1,30000,'5555555555',1,'paid',3,1795163969998,1795165769998),
(2,'3000000003','Khach3',1,1,30000,'3000000003',0,'cancelled',NULL,1795163971483,1795165771483),
(3,'3000000003','Khach3',1,1,30000,'5555555555',1,'paid',7,1795163972001,1795165772001),
(4,'3000000003','Khach3',1,1,30000,'3000000003',0,'cancelled',NULL,1795163972396,1795165772396),
(5,'3000000003','Khach3',1,1,30000,'3000000003',0,'cancelled',NULL,1795163972626,1795165772626),
(6,'3000000003','Khach3',1,1,30000,'3000000003',0,'expired',NULL,1795163972868,0),
(7,'3000000003','Khach3',1,1,30000,'3000000003',0,'paid',12,1795163973083,1795165773083),
(8,'7953814261135711669','Tuấn Minhh',1,1,30000,'7953814261135711669',0,'cancelled',NULL,1795347691705,1795349491705),
(9,'7953814261135711669','Tuấn Minhh',1,1,30000,'7953814261135711669',0,'expired',NULL,1795348047136,1795349847136);
/*!40000 ALTER TABLE `pending_orders` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `product_stock`
--

DROP TABLE IF EXISTS `product_stock`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `product_stock` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `product_id` int(11) NOT NULL,
  `content` text NOT NULL,
  `order_id` bigint(20) DEFAULT NULL,
  `created_at` bigint(20) NOT NULL,
  `pending_id` bigint(20) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `product_id` (`product_id`,`order_id`)
) ENGINE=InnoDB AUTO_INCREMENT=7 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `product_stock`
--

LOCK TABLES `product_stock` WRITE;
/*!40000 ALTER TABLE `product_stock` DISABLE KEYS */;
INSERT INTO `product_stock` VALUES
(1,1,'acc1|p1',3,1795163969952,NULL),
(2,1,'acc2|p2',2,1795163969952,NULL),
(3,1,'acc3|p3',7,1795163971466,NULL),
(4,1,'acc4|p4',12,1795163971773,NULL),
(5,1,'acc5|p5',NULL,1795163972352,NULL),
(6,1,'acc6|p6',NULL,1795163972352,NULL);
/*!40000 ALTER TABLE `product_stock` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `products`
--

DROP TABLE IF EXISTS `products`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `products` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `code` varchar(32) NOT NULL,
  `name` varchar(200) NOT NULL,
  `price` bigint(20) NOT NULL,
  `description` varchar(1000) NOT NULL DEFAULT '',
  `active` tinyint(4) NOT NULL DEFAULT 1,
  `created_at` bigint(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=2 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `products`
--

LOCK TABLES `products` WRITE;
/*!40000 ALTER TABLE `products` DISABLE KEYS */;
INSERT INTO `products` VALUES
(1,'NF1','Netflix 1 tháng',30000,'',1,1795163969860);
/*!40000 ALTER TABLE `products` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `rent_bots`
--

DROP TABLE IF EXISTS `rent_bots`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `rent_bots` (
  `owner_id` varchar(32) NOT NULL,
  `owner_name` varchar(100) NOT NULL DEFAULT '',
  `bot_uid` varchar(32) NOT NULL DEFAULT '',
  `bot_name` varchar(100) NOT NULL DEFAULT '',
  `imei` varchar(256) NOT NULL,
  `cookie` text NOT NULL,
  `user_agent` varchar(1024) NOT NULL,
  `status` varchar(16) NOT NULL DEFAULT 'pending',
  `expires_at` bigint(20) NOT NULL DEFAULT 0,
  `created_at` bigint(20) NOT NULL,
  `updated_at` bigint(20) NOT NULL,
  PRIMARY KEY (`owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `rent_bots`
--

LOCK TABLES `rent_bots` WRITE;
/*!40000 ALTER TABLE `rent_bots` DISABLE KEYS */;
/*!40000 ALTER TABLE `rent_bots` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `rent_packages`
--

DROP TABLE IF EXISTS `rent_packages`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `rent_packages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `days` int(11) NOT NULL,
  `price` bigint(20) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `rent_packages`
--

LOCK TABLES `rent_packages` WRITE;
/*!40000 ALTER TABLE `rent_packages` DISABLE KEYS */;
/*!40000 ALTER TABLE `rent_packages` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `settings`
--

DROP TABLE IF EXISTS `settings`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `settings` (
  `k` varchar(64) NOT NULL,
  `v` mediumtext NOT NULL,
  PRIMARY KEY (`k`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `settings`
--

LOCK TABLES `settings` WRITE;
/*!40000 ALTER TABLE `settings` DISABLE KEYS */;
INSERT INTO `settings` VALUES
('account:9999999999','{\"show_online_status\":0}'),
('autojoin:647384980853776687','{\"all\":true,\"groups\":{\"7982807259943285788\":true,\"1847558790650341495\":true,\"4001719656399252828\":true,\"8549026442170286192\":true,\"847880265247513872\":true,\"6463393513715956070\":true,\"921903683250115871\":true,\"4675355950867427382\":true,\"9024099279743898600\":true,\"7849385524737085498\":true,\"7129358607818162212\":true,\"6528153840713551948\":true,\"7466454927121476426\":true,\"3280687825648171091\":true,\"6365022668727787393\":true}}'),
('autojoin:9999999999','{\"all\":true,\"groups\":{\"5555555555\":true,\"6666666666\":true,\"4444444444\":true,\"4444444445\":true}}'),
('groups:647384980853776687','{\"7982807259943285788\":{\"activeBot\":true,\"botOffGroup\":false},\"1847558790650341495\":{\"activeBot\":true,\"botOffGroup\":false,\"welcomeGroup\":true}}'),
('groups:9999999999','{\"5555555555\":{\"activeBot\":true,\"botOffGroup\":false,\"removeLinks\":false,\"linkViolations\":{\"3100000031\":{\"name\":\"Tester3\",\"times\":[1795163971659]}},\"whiteLinks\":[],\"antiSpam\":false,\"welcomeGroup\":true,\"byeGroup\":true},\"6666666666\":{\"activeBot\":true,\"botOffGroup\":false}}'),
('highAdmins','[{\"uid\":\"8135904163720596028\",\"name\":\"Nguyễn Phi Hoàng\"}]'),
('pr:647384980853776687','{\"active\":true,\"autoAdd\":false,\"content\":\"sẵn 30kx 🌾\\n\\ncho thuê bot quảng cáo - tự động nhận đơn xu💕\\n\\n\\nnhận tạo bot - web bán xu - vật phẩm - acc theo yêu cầu❤\",\"times\":[],\"every\":70,\"images\":[\"https://photo-stal-24.zdn.vn/gr/jxl/256efb00a81f7e41270e/1WUpukvZIWSzSQ0ws2ZFt6p269vL4387rGQvg64Fq7EgGleMMp5z5xftwRoyHwHTRyT.jxl\"],\"videos\":[],\"card\":null,\"groups\":[\"8549026442170286192\",\"847880265247513872\",\"4675355950867427382\",\"6463393513715956070\",\"9024099279743898600\",\"921903683250115871\"],\"whitelist\":[]}'),
('pr:9999999999','{\"active\":true,\"autoAdd\":true,\"content\":\"Dòng 1\\nDòng 2\",\"times\":[\"08:00\",\"20:30\"],\"every\":0,\"images\":[\"https://img/1.jpg\"],\"videos\":[],\"card\":{\"uid\":\"1000000001\",\"text\":\"Liên hệ shop\"},\"groups\":[\"7777777777\",\"5555555555\",\"4444444444\"],\"whitelist\":[]}'),
('reply:647384980853776687','{\"private\":true,\"groups\":{\"1847558790650341495\":true}}'),
('restartNotice','null'),
('webSecret','\"858715fe4106d55d9bc606fff6bca7d9fd03f2969e56918ee3023c144dac949c\"'),
('welcomepm:647384980853776687','{\"message\":\"Chào bạn, cảm ơn đã tham gia nhóm {groupName}!\",\"card\":null,\"groups\":{\"7849385524737085498\":true,\"4001719656399252828\":true,\"6528153840713551948\":true,\"4675355950867427382\":true,\"7129358607818162212\":true,\"9024099279743898600\":true,\"8549026442170286192\":true,\"847880265247513872\":true,\"7982807259943285788\":true,\"7466454927121476426\":true,\"6463393513715956070\":true,\"1847558790650341495\":true,\"3280687825648171091\":true}}'),
('welcomepm:9999999999','{\"message\":\"Chào bạn đến {groupName}\",\"card\":null,\"groups\":{\"5555555555\":false,\"6666666666\":false}}'),
('xuChoices','{}');
/*!40000 ALTER TABLE `settings` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `topup_orders`
--

DROP TABLE IF EXISTS `topup_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `topup_orders` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `uid` varchar(32) NOT NULL,
  `name` varchar(100) NOT NULL DEFAULT '',
  `service_code` varchar(32) NOT NULL,
  `quantity` bigint(20) NOT NULL,
  `amount` bigint(20) NOT NULL,
  `account` varchar(100) NOT NULL,
  `status` varchar(16) NOT NULL,
  `thread_id` varchar(32) NOT NULL,
  `thread_type` tinyint(4) NOT NULL,
  `note` varchar(300) NOT NULL DEFAULT '',
  `created_at` bigint(20) NOT NULL,
  `expires_at` bigint(20) NOT NULL,
  `paid_at` bigint(20) DEFAULT NULL,
  `done_at` bigint(20) DEFAULT NULL,
  `claimed_by` varchar(32) DEFAULT NULL,
  `claimed_name` varchar(100) NOT NULL DEFAULT '',
  `buyer_note` varchar(300) DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `status` (`status`,`created_at`),
  KEY `uid` (`uid`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=20 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `topup_orders`
--

LOCK TABLES `topup_orders` WRITE;
/*!40000 ALTER TABLE `topup_orders` DISABLE KEYS */;
INSERT INTO `topup_orders` VALUES
(1,'8135904163720596028','Nguyễn Phi Hoàng','WEPLAY',1000,22000,'','expired','7982807259943285788',1,'',1795092359841,1795094159841,NULL,NULL,NULL,'',''),
(2,'7902154501735208318','Đỗ Quốc','WEPLAY',1000,22000,'','expired','7902154501735208318',0,'',1795097043638,1795098843638,NULL,NULL,NULL,'',''),
(3,'1593415816578668744','Đào Tạo Lái Xe','WEPLAY',2000,44000,'','expired','1593415816578668744',0,'',1795097198646,1795098998646,NULL,NULL,NULL,'',''),
(4,'1593415816578668744','Đào Tạo Lái Xe','WEPLAY',2000,44000,'','paid','1593415816578668744',0,'',1795097200165,1795099000165,1795097315850,NULL,NULL,'',''),
(5,'7966177384444424537','Bồ Art','WEPLAY',4000,88000,'','expired','7966177384444424537',0,'',1795100028909,1795101828909,NULL,NULL,NULL,'',''),
(6,'8592734027332541163','Yến Nhi','WEPLAY',15000,330000,'dynhii_144207','paid','8592734027332541163',0,'',1795101014278,1795102814278,1795101169843,NULL,NULL,'',''),
(7,'2204223827245865538','Mì Mì','WEPLAY',2000,44000,'banhmikute','paid','2204223827245865538',0,'',1795105699631,1795107499631,1795105734174,NULL,NULL,'',''),
(8,'2121877733449235878','Nhung','WEPLAY',1000,22000,'cn26230','paid','2121877733449235878',0,'',1795160343716,1795162143716,1795160368601,NULL,NULL,'',''),
(9,'3000000003','Khach3','WEPLAY',5000,110000,'12345678','paid','3000000003',0,'',1795163973674,1795165773674,1795163973674,NULL,NULL,'',''),
(10,'8787653977135390496','Dưn Dưn','WEPLAY',20000,440000,'','expired','8787653977135390496',0,'',1795173625329,1795175425329,NULL,NULL,NULL,'',''),
(11,'8606670148434859173','See','WEPLAY',5000,110000,'','expired','8606670148434859173',0,'',1795180038233,1795181838233,NULL,NULL,NULL,'',''),
(12,'8606670148434859173','See','WEPLAY',10000,220000,'','expired','8606670148434859173',0,'',1795180074072,1795181874072,NULL,NULL,NULL,'',''),
(13,'8135904163720596028','Nguyễn Phi Hoàng','WEPLAY',1000,22000,'','expired','8135904163720596028',0,'',1795180274681,1795182074681,NULL,NULL,NULL,'',''),
(14,'7805192786453409669','Bé Xuân Mai','WEPLAY',20000,440000,'','expired','7805192786453409669',0,'',1795187212671,1795189012671,NULL,NULL,NULL,'',''),
(15,'6538703785714218602','Thanh Nhàn','WEPLAY',2000,44000,'','expired','6538703785714218602',0,'',1795282152316,1795283952316,NULL,NULL,NULL,'',''),
(16,'1499809413009266180','Luna','WEPLAY',5000,110000,'','expired','1499809413009266180',0,'',1795318462096,1795320262096,NULL,NULL,NULL,'',''),
(17,'7953814261135711669','Tuấn Minhh','WEPLAY',1000,22000,'','expired','7953814261135711669',0,'',1795345148321,1795346948321,NULL,NULL,NULL,'',''),
(18,'7953814261135711669','Tuấn Minhh','WEPLAY',1000,22000,'winhaikamotmot','paid','7953814261135711669',0,'',1795348064375,1795349864375,1795348154386,NULL,NULL,'','Quà tặng bn'),
(19,'7902154501735208318','Đỗ Quốc','WEPLAY',1000,22000,'ddq_zbi','paid','7902154501735208318',0,'',1795350228347,1795352028347,1795350249129,NULL,NULL,'','');
/*!40000 ALTER TABLE `topup_orders` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `topup_services`
--

DROP TABLE IF EXISTS `topup_services`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `topup_services` (
  `code` varchar(32) NOT NULL,
  `name` varchar(100) NOT NULL,
  `unit` varchar(20) NOT NULL,
  `account_label` varchar(50) NOT NULL,
  `price_per_1000` bigint(20) NOT NULL,
  `min_qty` int(11) NOT NULL,
  `max_qty` int(11) NOT NULL,
  `step` int(11) NOT NULL,
  `packages` text NOT NULL,
  `active` tinyint(4) NOT NULL DEFAULT 1,
  `room` varchar(100) NOT NULL DEFAULT '',
  `staff_group` varchar(32) NOT NULL DEFAULT '',
  PRIMARY KEY (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `topup_services`
--

LOCK TABLES `topup_services` WRITE;
/*!40000 ALTER TABLE `topup_services` DISABLE KEYS */;
INSERT INTO `topup_services` VALUES
('WEPLAY','Xu WePlay','xu','ID WePlay',22000,1000,1000000,100,'[1000,2000,5000,10000,20000,50000,100000]',1,'v333983','1847558790650341495');
/*!40000 ALTER TABLE `topup_services` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `transactions`
--

DROP TABLE IF EXISTS `transactions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `transactions` (
  `id` bigint(20) NOT NULL AUTO_INCREMENT,
  `uid` varchar(32) NOT NULL,
  `amount` bigint(20) NOT NULL,
  `balance_after` bigint(20) NOT NULL,
  `type` varchar(16) NOT NULL,
  `ref` varchar(160) DEFAULT NULL,
  `note` varchar(500) NOT NULL DEFAULT '',
  `created_at` bigint(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ref` (`ref`),
  KEY `uid` (`uid`,`created_at`)
) ENGINE=InnoDB AUTO_INCREMENT=27 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `transactions`
--

LOCK TABLES `transactions` WRITE;
/*!40000 ALTER TABLE `transactions` DISABLE KEYS */;
INSERT INTO `transactions` VALUES
(1,'1593415816578668744',44000,44000,'deposit','SEPAY:100921011','Nạp qua ngân hàng (SePay #100921011)',1795097315832),
(2,'1593415816578668744',-44000,0,'topup',NULL,'2000 WEPLAY (đơn XU4)',1795097315846),
(3,'8592734027332541163',330000,330000,'deposit','SEPAY:100937086','Nạp qua ngân hàng (SePay #100937086)',1795101169824),
(4,'8592734027332541163',-330000,0,'topup',NULL,'15000 WEPLAY (đơn XU6)',1795101169833),
(5,'2204223827245865538',44000,44000,'deposit','SEPAY:100952777','Nạp qua ngân hàng (SePay #100952777)',1795105734165),
(6,'2204223827245865538',-44000,0,'topup',NULL,'2000 WEPLAY (đơn XU7)',1795105734172),
(7,'2121877733449235878',22000,22000,'deposit','SEPAY:101088888','Nạp qua ngân hàng (SePay #101088888)',1795160368588),
(8,'2121877733449235878',-22000,0,'topup',NULL,'1000 WEPLAY (đơn XU8)',1795160368597),
(9,'4000000004',100000,100000,'admin',NULL,'Cộng tiền bởi admin 1000000001',1795163970777),
(10,'4000000004',-30000,70000,'buy',NULL,'Mua 1 x NF1 (đơn #2)',1795163970798),
(11,'3000000003',30000,30000,'deposit','SEPAY:101','Nạp qua ngân hàng (SePay #101) cho đơn chờ DH1',1795163970821),
(12,'3000000003',-30000,0,'buy',NULL,'Mua 1 x NF1 (đơn #3)',1795163970831),
(13,'3000000003',30000,30000,'deposit','SEPAY:102','Nạp qua ngân hàng (SePay #102) cho đơn chờ DH1',1795163971253),
(14,'3000000003',-30000,0,'admin',NULL,'Trừ tiền bởi admin 1000000001',1795163971323),
(15,'3000000003',10000,10000,'deposit','SEPAY:103','Nạp qua ngân hàng (SePay #103) cho đơn chờ DH2',1795163971701),
(16,'3000000003',30000,40000,'deposit','SEPAY:104','Nạp qua ngân hàng (SePay #104) cho đơn chờ DH3',1795163972286),
(17,'3000000003',-30000,10000,'buy',NULL,'Mua 1 x NF1 (đơn #7)',1795163972322),
(18,'3000000003',-10000,0,'admin',NULL,'Trừ tiền bởi admin 1000000001',1795163973063),
(19,'3000000003',30000,30000,'deposit','SEPAY:105','Nạp qua ngân hàng (SePay #105) cho đơn chờ DH7',1795163973257),
(20,'3000000003',-30000,0,'buy',NULL,'Mua 1 x NF1 (đơn #12)',1795163973270),
(21,'3000000003',200000,200000,'admin',NULL,'Cộng tiền bởi admin 1000000001',1795163973664),
(22,'3000000003',-110000,90000,'topup',NULL,'5000 xu Xu WePlay (đơn XU9)',1795163973675),
(23,'7953814261135711669',22000,22000,'deposit','SEPAY:101696835','Nạp qua ngân hàng (SePay #101696835)',1795348154367),
(24,'7953814261135711669',-22000,0,'topup',NULL,'1000 WEPLAY (đơn XU18)',1795348154385),
(25,'7902154501735208318',22000,22000,'deposit','SEPAY:101705285','Nạp qua ngân hàng (SePay #101705285)',1795350249116),
(26,'7902154501735208318',-22000,0,'topup',NULL,'1000 WEPLAY (đơn XU19)',1795350249126);
/*!40000 ALTER TABLE `transactions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `wallets`
--

DROP TABLE IF EXISTS `wallets`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!40101 SET character_set_client = utf8mb4 */;
CREATE TABLE `wallets` (
  `uid` varchar(32) NOT NULL,
  `name` varchar(100) NOT NULL DEFAULT '',
  `balance` bigint(20) NOT NULL DEFAULT 0,
  `updated_at` bigint(20) NOT NULL,
  PRIMARY KEY (`uid`),
  CONSTRAINT `CONSTRAINT_1` CHECK (`balance` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `wallets`
--

LOCK TABLES `wallets` WRITE;
/*!40000 ALTER TABLE `wallets` DISABLE KEYS */;
INSERT INTO `wallets` VALUES
('1000000001','Tester',0,1795163969827),
('1593415816578668744','Đào Tạo Lái Xe',0,1795097315846),
('2121877733449235878','Nhung',0,1795160368597),
('2204223827245865538','Mì Mì',0,1795105734172),
('3000000003','Khach3',90000,1795163973675),
('4000000004','Khach4',70000,1795163970798),
('7902154501735208318','Đỗ Quốc',0,1795350249126),
('7953814261135711669','Tuấn Minhh',0,1795348154385),
('8135904163720596028','Nguyễn Phi Hoàng',0,1795092334377),
('8592734027332541163','Yến Nhi',0,1795101169833),
('8800000088','User8',0,1795163971124);
/*!40000 ALTER TABLE `wallets` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping routines for database 'zalobotsell'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2026-11-22 21:42:05
