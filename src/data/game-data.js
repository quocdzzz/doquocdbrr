// Rich Vietnamese dictionaries & question banks for minigames (noitu, doantu, vuatiengviet, duoihinhbatchu, ailatrieuphu).

const RAW_NOITU_WORDS = `
an bình,an cư,an khang,an lành,an ninh,an nhiên,an ủi,an toàn,an tâm,an tọa,an phận,an bài
ánh dương,ánh đèn,ánh lửa,ánh mắt,ánh nắng,ánh sáng,ánh sao,ánh trăng,ánh bạc,ánh vàng
áo dài,áo gió,áo khoác,áo len,áo mưa,áo phông,áo sơmi,áo thu,áo ấm,áo giáp,áo choàng
âm nhạc,âm thanh,âm vang,âm hưởng,âm thầm,âm u,âm dương,âm lịch,âm mưu,âm sắc,âm vực
ẩm thực,ẩm ướt,ẩm mốc,ấm áp,ấm cúng,ấm lòng,ấm no,ấm êm,ấm trà,ẩn nấp,ẩn số,ẩn mình
ba mẹ,ba lô,bác sĩ,bác học,bác ái,bạc hà,bạc màu,bạc tình,bạc triệu,bạch cầu,bạch dương,bạch mã,bạch tuộc
bài bạc,bài ca,bài hát,bài học,bài tập,bài thơ,bài văn,bài toán,bãi biển,bãi cát,bãi cỏ,bãi đậu
ban công,ban đầu,ban đêm,ban mai,ban ngày,ban nhạc,ban phát,ban tặng,bàn bạc,bàn chải,bàn chân,bàn cờ,bàn đạp,bàn giao,bàn ghế,bàn phím,bàn tay,bàn thờ,bàn tán,bản đồ,bản lĩnh,bản năng,bản nhạc,bản quyền,bản sắc,bản thân,bản tin,bản vẽ,bạn bè,bạn đọc,bạn đời,bạn gái,bạn học,bạn thân,bạn trai
bánh bao,bánh bèo,bánh chưng,bánh cuốn,bánh đa,bánh kem,bánh mì,bánh ngọt,bánh phở,bánh quy,bánh tét,bánh tráng,bánh xèo
bao bọc,bao dung,bao gồm,bao hàm,bao la,bao quát,bao tay,bao tải,bào ngư,bào mòn,bảo bối,bảo đảm,bảo hành,bảo hiểm,bảo kê,bảo mật,bảo quản,bảo tàng,bảo toàn,bảo trợ,bảo vệ,báo cáo,báo chí,báo danh,báo động,báo hiệu,báo ứng,bão tố,bão hòa
bát ngát,bát phở,bát đĩa,bát quái,bay bổng,bay cao,bay lượn,bay màu,bay nhảy,bày biện,bày tỏ,bày trí
bắc cực,bắc đẩu,bắc nam,băn khoăn,băng băng,băng chuyền,băng đảng,băng giá,băng keo,băng sơn,băng thông,băng tuyết,bằng cấp,bằng chứng,bằng hữu,bằng lòng,bằng phẳng
bắt buộc,bắt chước,bắt cóc,bắt đầu,bắt gặp,bắt kịp,bắt mắt,bắt nạt,bắt nguồn,bắt tay,bắt giữ
bất an,bất biến,bất bình,bất chợt,bất công,bất diệt,bất động,bất hạnh,bất hòa,bất khuất,bất ngờ,bất ổn,bất tận,bất tử,bất thường
bầu bạn,bầu bí,bầu cử,bầu không,bầu sữa,bầu trời,bé bỏng,bé con,bé nhỏ,bè bạn,bè phái,bến bờ,bến cảng,bến đò,bến tàu,bến xe,bền bỉ,bền chặt,bền lâu,bền vững
bệnh án,bệnh nhân,bệnh tật,bệnh viện,bí ẩn,bí đao,bí quyết,bí mật,bí ngô,bí thư,bí truyền
bìa cứng,bìa sách,biên bản,biên cương,biên giới,biên hòa,biên kịch,biên niên,biên tập,biển báo,biển cả,biển đông,biển hiệu,biển lớn,biển số,biến cố,biến dạng,biến đổi,biến động,biến hóa,biến mất,biến số,biến thái,biến thiên
biết bao,biết điều,biết ơn,biệt danh,biệt hiệu,biệt lập,biệt ly,biệt thự,biệt tài
biểu cảm,biểu diễn,biểu đồ,biểu hiện,biểu ngữ,biểu quyết,biểu tình,biểu tượng
bình an,bình đẳng,bình dị,bình định,bình hoa,bình luận,bình minh,bình nguyên,bình ổn,bình phẩm,bình quân,bình tĩnh,bình thường,bình yên
bó hoa,bó tay,bò bía,bò khô,bò sữa,bò viên,bỏ cuộc,bỏ lỡ,bỏ mặc,bỏ phiếu,bỏ qua,bỏ rơi,bỏ túi
bóng bàn,bóng bay,bóng chuyền,bóng đá,bóng đèn,bóng đêm,bóng gió,bóng loáng,bóng mát,bóng rổ,bóng tối,bóng dáng
bộ binh,bộ cánh,bộ dạng,bộ đội,bộ lạc,bộ mặt,bộ môn,bộ não,bộ nhớ,bộ phận,bộ phim,bộ tộc,bộ trưởng,bộ xương
bồi bổ,bồi dưỡng,bồi hồi,bồi thường,bồi thẩm,bội bạc,bội số,bội thu,bội ước
bông cải,bông gòn,bông hoa,bông lúa,bông tai,bông tuyết,bồng bềnh,bồng bột,bổng lộc
bờ biển,bờ bụi,bờ cõi,bờ đê,bờ sông,bờ vai,bờ vực,bơi lội,bơi sải,bơi thuyền,bởi lẽ,bởi vậy
búi tóc,bùn đất,bùn lầy,bún bò,bún chả,bún đậu,bún mắm,bún ốc,bún riêu,bùng binh,bùng cháy,bùng nổ,bùng phát
bút bi,bút chì,bút danh,bút ký,bút lông,bút máy,bút mực,bút tích
bức ảnh,bức họa,bức tranh,bức thư,bức tường,bức xúc,bừng sáng,bừng tỉnh,bước chân,bước đi,bước ngoặt,bước tiến,bưởi diễn,bươm bướm,bưu cục,bưu điện,bưu kiện,bưu phẩm,bưu thiếp
ca dao,ca kịch,ca khúc,ca ngợi,ca nhạc,ca sĩ,ca tụng,cà chua,cà khịa,cà phê,cà pháo,cà rốt,cà tím,cà ri
cá biệt,cá cảnh,cá chép,cá cơm,cá heo,cá hồi,cá koi,cá lóc,cá mập,cá nhân,cá ngừ,cá rô,cá sấu,cá tính,cá thu,cá trê,cá vàng,cá viên,cá voi
các bạn,cách âm,cách biệt,cách ly,cách mạng,cách ngôn,cách nhiệt,cách tân,cách thức
cải biên,cải cách,cải thiện,cải tiến,cải tổ,cải trang,cải tạo,cải xoăn,cãi cọ,cãi vã
cam chịu,cam kết,cam đoan,cam go,cam lòng,cam quýt,cam sành,cam thảo
cảm biến,cảm cúm,cảm động,cảm giác,cảm hóa,cảm hứng,cảm kích,cảm lạnh,cảm mến,cảm nắng,cảm nhận,cảm ơn,cảm phục,cảm xúc,cảm tính,cảm tình,cảm thấy,cảm thông,cảm giác
cán bộ,cán cân,cán đích,cán sự,cạn kiệt,cạn lời,cạn tình
canh bạc,canh chua,canh gác,canh giữ,canh me,canh tân,canh tác,cành cây,cành hoa,cành lá,cảnh báo,cảnh đẹp,cảnh giác,cảnh ngộ,cảnh quan,cảnh sát,cảnh sắc,cảnh tượng,cảnh vật,cánh buồm,cánh chim,cánh cổng,cánh cửa,cánh đồng,cánh hoa,cánh quạt,cánh tay,cạnh tranh
cao áp,cao cả,cao cấp,cao cổ,cao điểm,cao độ,cao học,cao hứng,cao kiến,cao lương,cao ngạo,cao nguyên,cao niên,cao quý,cao ráo,cao sang,cao siêu,cao tốc,cao thủ,cao thượng,cao trào,cao tuổi,cao vút
cáo biệt,cáo buộc,cáo lỗi,cáo phó,cáo trạng,cáp treo,cát bụi,cát trắng,cát tường
cay cú,cay đắng,cay mắt,cay nồng,cay xè,cày bừa,cày cuốc,cày đêm,cày game
căn bản,căn bệnh,căn cứ,căn cước,căn hộ,căn nguyên,căn nhà,căn phòng,căn tính
căng thẳng,căng tin,căng tròn,cắt cổ,cắt cơm,cắt cử,cắt đứt,cắt giảm,cắt nghĩa,cắt tóc
câm lặng,câm nín,cầm ca,cầm chắc,cầm cố,cầm cự,cầm đầu,cầm đồ,cầm hơi,cầm kỳ,cầm lòng,cầm nắm,cầm quyền,cầm tay,cẩm nang,cẩm thạch,cẩm tú,cấm chỉ,cấm đoán,cấm kỵ,cấm vận
cân bằng,cân đối,cân nặng,cân nhắc,cân sức,cân xứng,cần cù,cần câu,cần gạt,cần kíp,cần lao,cần mẫn,cần thiết,cẩn mật,cẩn thận,cẩn trọng,cận cảnh,cận chiến,cận đại,cận kề,cận thị,cận vệ
cấp bậc,cấp báo,cấp cứu,cấp dưỡng,cấp độ,cấp phát,cấp phép,cấp số,cấp thiết,cấp tiến,cập bến,cập nhật
câu cá,câu chuyện,câu đố,câu đối,câu giờ,câu hát,câu hỏi,câu kéo,câu lạc,câu nói,câu thơ,câu trả,câu văn
cầu an,cầu bình,cầu bông,cầu cạnh,cầu chì,cầu cứu,cầu dao,cầu duyên,cầu hòa,cầu hôn,cầu kỳ,cầu lông,cầu may,cầu mong,cầu nguyện,cầu nối,cầu thang,cầu thủ,cầu tiến,cầu toàn,cầu trường,cầu vồng,cầu vượt
cấu hình,cấu kết,cấu tạo,cấu thành,cấu trúc,cấu xé
cây bàng,cây bút,cây cầu,cây cảnh,cây cỏ,cây cối,cây đa,cây đàn,cây đũa,cây kem,cây kim,cây lúa,cây nêu,cây số,cây thông,cây tre,cây xanh,cây xăng
cha chú,cha con,cha mẹ,cha ông,chà bông,chà đạp,chà xát,chả cá,chả giò,chả lụa,chả nem,chả quế
chai lọ,chai lì,chai mặt,chai nước,chai sạn,chài lưới,chải chuốt,chải đầu,chải tóc
chạm khắc,chạm mặt,chạm ngõ,chạm tay,chạm trán,chạm trổ,chán chường,chán ghét,chán ngán,chán nản
chan hòa,chan chứa,chàng trai,chàng rể,chánh án,chánh điện,chánh văn
chào cờ,chào đón,chào đời,chào hàng,chào hỏi,chào mừng,chào thua,cháo gà,cháo hành,cháo lòng,cháo trắng,cháo vịt
cháu chắt,cháu con,cháu ngoại,cháu nội,cháy bỏng,cháy hàng,cháy nhà,cháy rừng,cháy túi
chạy bộ,chạy chọt,chạy đua,chạy show,chạy thoát,chạy trốn,chạy vạy
chắc ăn,chắc chắn,chắc dạ,chắc nịch,chắc tay,chăm bẵm,chăm chỉ,chăm chú,chăm lo,chăm nom,chăm sóc
chăn bông,chăn dắt,chăn gối,chăn màn,chăn nuôi,chăn thả,chặn đứng,chặn đường,chặn họng
chặt chẽ,chặt chém,chặt đứt,chân chính,chân dung,chân đất,chân lý,chân mày,chân phương,chân quê,chân thành,chân thật,chân thực,chân tình,chân trời,chân tướng,chân váy
chần chừ,chần chờ,chẩn đoán,chấn chỉnh,chấn động,chấn hưng,chấn thương,chấn áp
chấp bút,chấp chính,chấp hành,chấp nhận,chấp thuận,chấp vá,chập chờn,chập điện,chập mạch,chập tối
chất béo,chất cháy,chất chứa,chất đạm,chất độc,chất liệu,chất lượng,chất phác,chất vấn,chất xám,chật chội,chật hẹp,chật ních,chật vật
châu á,châu âu,châu báu,châu chấu,châu lục,châu mỹ,châu ngọc,châu phi,châu thổ,châu úc
che chắn,che chở,che đậy,che giấu,che khuất,che lấp,che mắt,che mưa,che nắng
chè bưởi,chè đậu,chè kho,chè sen,chè thái,chè trôi,chè xanh
chém gió,chém giết,chém mướn,chen chân,chen chúc,chen lấn,chen ngang,chén bát,chén cơm,chén đũa,chén rượu,chén trà
chèo bẻo,chèo chống,chèo đò,chèo kéo,chèo thuyền,chế biến,chế giễu,chế độ,chế ngự,chế phẩm,chế tác,chế tạo
chết chóc,chết đuối,chết lặng,chết mê,chết ngất,chết tiệt,chết tươi
chi bộ,chi cục,chiêu đãi,chiêu mộ,chiêu trò,chiều cao,chiều chuộng,chiều dài,chiều hôm,chiều hướng,chiều ngang,chiều rộng,chiều sâu,chiều tà,chiều tối
chiến binh,chiến công,chiến cuộc,chiến dịch,chiến đấu,chiến hạm,chiến hữu,chiến khu,chiến lược,chiến mã,chiến sĩ,chiến thắng,chiến thuật,chiến tranh,chiến trường,chiến tuyến
chim bói,chim cánh,chim chóc,chim công,chim cút,chim ưng,chim yến,chim sẻ,chim sâu,chim trời
chìm đắm,chìm lỉm,chìm nghỉm,chìm xuồng,chín chắn,chín muồi,chín chắn,chính biến,chính chủ,chính danh,chính đáng,chính đạo,chính diện,chính khách,chính nghĩa,chính phủ,chính quyền,chính sách,chính sử,chính thức,chính trực,chính trị,chính xác
cho đi,cho hay,cho phép,cho qua,cho tặng,chó con,chó mực,chó sói,chó săn,chọn lọc,chọn lựa
chóng mặt,chóng vánh,chóng lớn,chóng quên,chống chọi,chống cự,chống đối,chống lưng,chống trả
chờ đợi,chờ mong,chờ thời,chợ búa,chợ đêm,chợ nổi,chợ quê,chợ tết,chợ trời
chơi bời,chơi chữ,chơi đùa,chơi khăm,chơi lớn,chơi ngông,chơi trội,chơi vơi,chơi xấu
chủ biên,chủ chốt,chủ công,chủ đề,chủ điểm,chủ động,chủ yếu,chủ hôn,chủ lực,chủ mưu,chủ nghĩa,chủ nhà,chủ nhật,chủ nhân,chủ nhiệm,chủ quán,chủ quản,chủ quyền,chủ sở,chủ tịch,chủ tọa,chủ trương,chủ trì
chua cay,chua chát,chua loét,chua ngoa,chua ngọt,chùa chiền,chuẩn bị,chuẩn mực,chuẩn xác,chuẩn y
chúc mừng,chúc phúc,chúc tết,chúc tụng,chục triệu,chung cư,chung cuộc,chung đụng,chung kết,chung lưng,chung quanh,chung quy,chung sức,chung thủy,chung tình,chung vui
chúng bạn,chúng mình,chúng sinh,chúng ta,chúng tôi,chuối chiên,chuối hột,chuối tiêu,chuồn chuồn,chuông gió,chuông reo,chuột bạch,chuột chũi,chuột đồng,chuột máy,chuột rút,chuột túi
chụp ảnh,chụp hình,chụp mũ,chụp xquang,chuyên án,chuyên cần,chuyên chính,chuyên dùng,chuyên gia,chuyên khoa,chuyên môn,chuyên ngành,chuyên nghiệp,chuyên sâu,chuyên tâm,chuyên trách,chuyên viên
chuyển biến,chuyển dịch,chuyển động,chuyển giao,chuyển hóa,chuyển khoản,chuyển lời,chuyển mình,chuyển nhượng,chuyển phát,chuyển tiếp,chuyển đổi
chuyện cũ,chuyện đời,chuyện ma,chuyện nhỏ,chuyện phiếm,chuyện riêng,chuyện trò,chuyện vui
chữ cái,chữ ký,chữ nghĩa,chữ số,chữ tín,chữ viết,chữa bệnh,chữa cháy,chữa lành,chữa trị
chức danh,chức năng,chức phẩm,chức quyền,chức sắc,chức tước,chức vụ,chứng bệnh,chứng chỉ,chứng cứ,chứng giám,chứng kiến,chứng khoán,chứng minh,chứng nhận,chứng thực,chứng từ
chương mục,chương trình,chướng ngại,chướng mắt,chướng tai
cô bé,cô đơn,cô dâu,cô độc,cô đọng,cô gái,cô giáo,cô lập,cô nương,cô quạnh,cô chú
cổ điển,cổ động,cổ đông,cổ kính,cổ loa,cổ phiếu,cổ phần,cổ phục,cổ sinh,cổ tích,cổ truyền,cổ vật,cổ vũ,cổ xưa
cố chấp,cố định,cố đô,cố gắng,cố hương,cố hữu,cố nhân,cố sát,cố tình,cố thủ,cố tri,cố vấn,cố ý
cốc nước,cốc trà,cội nguồn,cội rễ,côn đồ,côn trùng,cồn cát,cồn cào,cồn thuốc
công an,công bằng,công bố,công cha,công chính,công chức,công chứng,công cộng,công cụ,công cuộc,công dân,công danh,công dung,công đức,công hàm,công hiệu,công khai,công kích,công lao,công lập,công lý,công nghệ,công nghiệp,công nhân,công nhận,công nợ,công ơn,công phá,công phu,công quả,công suất,công sức,công tác,công tâm,công thành,công thức,công thương,công tố,công trình,công ty,công tử,công ước,công việc,công viên,công vụ,công ích
cổng chào,cổng làng,cổng trời,cổng vào,cộng đồng,cộng hòa,cộng hưởng,cộng sản,cộng sự,cộng tác
cốt cách,cốt lõi,cốt truyện,cốt tủy,cột cờ,cột đèn,cột điện,cột mốc,cột sống,cột trụ
cơ bản,cơ bắp,cơ cấu,cơ chế,cơ cực,cơ duyên,cơ địa,cơ điện,cơ đồ,cơ động,cơ giới,cơ hàn,cơ hội,cơ khí,cơ may,cơ mưu,cơ năng,cơ ngơi,cơ quan,cơ sở,cơ thể,cơ trưởng,cơ xưởng
cờ bạc,cờ caro,cờ đỏ,cờ hiệu,cờ lễ,cờ tướng,cờ vây,cờ vua,cởi mở,cởi trói
cơm áo,cơm bụi,cơm cháy,cơm chiên,cơm cuộn,cơm gà,cơm hộp,cơm nắm,cơm niêu,cơm nguội,cơm rang,cơm tấm,cơm trắng
cơn bão,cơn đau,cơn gió,cơn giận,cơn lốc,cơn mê,cơn mơ,cơn mưa,cơn sốt
cuộc chiến,cuộc chơi,cuộc đời,cuộc gọi,cuộc hẹn,cuộc họp,cuộc sống,cuộc thi,cuộc tình,cuộc vui
cuối cùng,cuối năm,cuối tháng,cuối tuần,cuối xuân,cuốn hút,cuốn sách,cuốn phim,cuồng nhiệt,cuồng phong,cuồng tín,cuồng si
cứu cánh,cứu hộ,cứu hỏa,cứu khổ,cứu nạn,cứu nguy,cứu rỗi,cứu thương,cứu trợ,cứu vãn,cứu viện
cử chỉ,cử động,cử hành,cử nhân,cử tọa,cự ly,cự tuyệt,cửa biển,cửa hàng,cửa hiệu,cửa khẩu,cửa kính,cửa mình,cửa ngõ,cửa nhà,cửa sổ,cửa tiệm
cực đoan,cực độ,cực hạn,cực hình,cực khổ,cực kỳ,cực lạc,cực lực,cực phẩm,cực quang,cực trị
cứng cáp,cứng cỏi,cứng đầu,cứng nhắc,cứng rắn,cười đùa,cười duyên,cười gượng,cười khẩy,cười lớn,cười mỉm,cười nói,cười tươi,cười vang
cưới hỏi,cưới xin,cưỡng bức,cưỡng chế,cưỡng đoạt,cưỡng ép,cưỡng hôn
da dẻ,da diết,da thịt,da trắng,da vàng,dạ dày,dạ hội,dạ hương,dạ khúc,dạ tiệc,dạ quang
dài dòng,dài hạn,dài hơi,dài lâu,dài ngoằng,dại dột,dại khờ,dạy bảo,dạy dỗ,dạy học
dám nghĩ,dám làm,dàn dựng,dàn giáo,dàn hòa,dàn nhạc,dàn xếp,dân ca,dân chủ,dân cư,dân gian,dân lập,dân quân,dân số,dân sự,dân tộc,dân trí,dân vận,dân vũ
dần dà,dần dần,dẫn chứng,dẫn đầu,dẫn đường,dẫn giải,dẫn nhập,dẫn truyền,dẫn xuất
dầu ăn,dầu gội,dầu hỏa,dầu khí,dầu mỏ,dầu nhớt,dầu xả,dấu ấn,dấu chấm,dấu chân,dấu hiệu,dấu hỏi,dấu tích,dấu vân,dấu vết
dâu tây,dâu rể,dây chuyền,dây cung,dây cáp,dây đàn,dây đồng,dây dưa,dây leo,dây lưng,dây nịt,dây rút,dây thần,dây thừng,dây xích
dễ chịu,dễ dãi,dễ dàng,dễ hiểu,dễ mến,dễ nghe,dễ nhìn,dễ tính,dễ thương,dễ thở
di ảnh,di chúc,di chuyển,di cư,di dân,di hài,di họa,di ngôn,di sản,di tích,di tản,di truyền,di vật
dị biệt,dị dạng,dị đoan,dị giáo,dị hình,dị nhân,dị ứng,dị thường,dịu dàng,dịu êm,dịu hiền,dịu mát,dịu ngọt
dịch bệnh,dịch chuyển,dịch giả,dịch thuật,dịch vụ,dịch vị,diễn biến,diễn đàn,diễn đạt,diễn giải,diễn họa,diễn kịch,diễn tả,diễn tập,diễn thuyết,diễn tiến,diễn văn,diễn viên,diễn xuất
diện kiến,diện mạo,diện tích,diệt chủng,diệt khuẩn,diệt trừ,diệt vong,diệu kế,diệu kỳ,diệu thủ,diệu pháp
dinh dưỡng,dinh thự,dinh điền,dính dáng,dính dấp,dính liền,dính líu,dính mắc,dịp may,dịp tết
do dự,do thám,doanh nghiệp,doanh nhân,doanh số,doanh thu,doanh trại
dò dẫm,dò hỏi,dò la,dò tìm,dò xét,dọc đường,dọc ngang,dọn dẹp,dọn nhà,dọn phòng,dòng chảy,dòng dõi,dòng điện,dòng họ,dòng máu,dòng sông,dòng thác,dòng tiền,dòng thời
dồi dào,dối gian,dối lừa,dối trá,dồn dập,dồn ép,dồn nén,dồn sức,dông bão,dông gió,dông tố
du ca,du côn,du đãng,du hành,du học,du khách,du kích,du lịch,du mục,du ngoạn,du nhập,du thuyền,du xuân
dù sao,dụng cụ,dụng công,dụng tâm,dụng võ,dụng ý,dung dịch,dung hòa,dung hợp,dung lượng,dung mạo,dung môi,dung nạp,dung nhan,dung sai,dung thứ,dung tích
dũng cảm,dũng khí,dũng mãnh,dũng sĩ,dũng tướng,duy nhất,duy tâm,duy tân,duy trì,duy vật
duyên dáng,duyên cớ,duyên hải,duyên nợ,duyên phận,duyên số,duyệt binh,duyệt web
dư âm,dư chấn,dư dả,dư giả,dư luận,dư thừa,dư vị,dự án,dự báo,dự bị,dự chi,dự đoán,dự định,dự kiến,dự luật,dự phòng,dự thảo,dự thi,dự thưởng,dự tính,dự toán,dự trữ
dừa khô,dừa tươi,dừa xiêm,dưa chuột,dưa gang,dưa hấu,dưa leo,dưa lưới,dưa muối
dược liệu,dược phẩm,dược sĩ,dược thảo,dưới đất,dưới nước,dương cầm,dương gian,dương lịch,dương thế,dương tính,dưỡng chất,dưỡng khí,dưỡng lão,dưỡng sinh,dưỡng sức,dưỡng tâm
đa dạng,đa chiều,đa cảm,đa diện,đa giác,đa khoa,đa nghi,đa nguyên,đa nhân,đa số,đa tài,đa tình,đa thức
đà điểu,đà lạt,đà nẵng,đá bóng,đá cầu,đá quý,đá tảng,đá viên,đá vôi,đá xanh
đài hoa,đài phát,đài sen,đài tưởng,đãi ngộ,đại bác,đại bang,đại biểu,đại ca,đại chiến,đại công,đại cục,đại diện,đại dương,đại gia,đại hạn,đại học,đại hội,đại lộ,đại lượng,đại lý,đại lượng,đại nạn,đại nghĩa,đại nhân,đại pháp,đại phú,đại quân,đại sứ,đại tá,đại thắng,đại thể,đại tiệc,đại tướng,đại úy,đại vương
đam mê,đàm đạo,đàm luận,đàm phán,đàm thoại,đảm bảo,đảm đang,đảm đương,đảm nhiệm,đảm trách,đám cưới,đám đông,đám hỏi,đám ma,đám mây,đám tang
đan len,đan xen,đàn anh,đàn áp,đàn bà,đàn bầu,đàn chim,đàn em,đàn ông,đàn hồi,đàn hương,đàn tranh,đàn violin
đáng giá,đáng kể,đáng khen,đáng kính,đáng lẽ,đáng mừng,đáng ngại,đáng ngờ,đáng nói,đáng sợ,đáng tiếc,đáng tin,đáng yêu
đánh bạc,đánh bại,đánh bắt,đánh bóng,đánh đổi,đánh giá,đánh dấu,đánh đố,đánh ghen,đánh lạc,đánh lừa,đánh máy,đánh mất,đánh nhau,đánh răng,đánh rơi,đánh thức,đánh thuế,đánh trống,đánh vần
đao kiếm,đao phủ,đào bới,đào hoa,đào mỏ,đào ngũ,đào tạo,đào thải,đảo chính,đảo lộn,đảo ngược
đạo diễn,đạo đức,đạo giáo,đạo hàm,đạo luật,đạo lý,đạo mạo,đạo nghĩa,đạo nhạc,đạo sĩ,đạo văn
đáp án,đáp lễ,đáp lời,đáp nghĩa,đáp số,đáp trả,đáp ứng,đạp xe,đạt chuẩn,đạt điểm,đạt được
đau buồn,đau đầu,đau đớn,đau khổ,đau lòng,đau lưng,đau mắt,đau nhói,đau nhức,đau răng,đau thương,đau xót
đắc chí,đắc đạo,đắc địa,đắc lực,đắc thắng,đắc tội,đắc ý
đặc biệt,đặc cách,đặc công,đặc điểm,đặc hiệu,đặc khu,đặc nhiệm,đặc phái,đặc quyền,đặc sản,đặc sắc,đặc tả,đặc thù,đặc tính,đặc trị,đặc trưng,đặc vụ,đặc xá
đăng bài,đăng đàn,đăng kiểm,đăng ký,đăng nhập,đăng quang,đăng tải,đăng xuất
đẳng cấp,đẳng thức,đắng cay,đắng lòng,đắng ngắt
đắt đỏ,đắt giá,đắt hàng,đắt khách,đắt tiền,đặt cược,đặt hàng,đặt lịch,đặt mua,đặt tên,đặt tiệc,đặt vé
đâm chồi,đâm đầu,đâm thuê,đậm đà,đậm đặc,đậm nét,đậm sâu
đất cát,đất đai,đất khách,đất lành,đất liền,đất mẹ,đất nước,đất sét,đất thánh,đất trời
đầu bảng,đầu bếp,đầu cơ,đầu công,đầu đàn,đầu độc,đầu đuôi,đầu gối,đầu hàng,đầu mùa,đầu mối,đầu năm,đầu não,đầu óc,đầu ra,đầu quân,đầu sỏ,đầu tàu,đầu tiên,đầu tóc,đầu thú,đầu tư,đầu vào,đầu xuân
đấu giá,đấu khẩu,đấu kiếm,đấu lý,đấu pháp,đấu súng,đấu thầu,đấu tố,đấu tranh,đấu trí,đấu trường,đấu vật
đậu bắp,đậu đen,đậu đỏ,đậu hũ,đậu nành,đậu phộng,đậu phụ,đậu tương,đậu xanh
đầy đủ,đầy đặn,đầy ắp,đầy rẫy,đầy tớ,đẩy lùi,đẩy mạnh,đẩy nhanh
đe dọa,đè bẹp,đè nén,đem lại,đem đến,đen đủi,đen kịt,đen láy,đen tối,đen trắng
đèn cầy,đèn chùm,đèn cù,đèn dầu,đèn đường,đèn giao,đèn hoa,đèn kéo,đèn lồng,đèn ngủ,đèn pha,đèn pin,đèn sưởi,đèn trời
đeo bám,đeo đuổi,đeo kính,đeo nhẫn,đẹp đẽ,đẹp đôi,đẹp gái,đẹp lòng,đẹp mắt,đẹp nết,đẹp trai
đê điều,đê hèn,đê tiện,đề án,đề bài,đề bạt,đề cao,đề cập,đề cử,đề đạt,đề kháng,đề mục,đề nghị,đề phòng,đề tài,đề thi,đề xuất
để dành,để lại,để mắt,để tâm,để tang,để ý,đế chế,đế quốc,đế vương
đêm dài,đêm đen,đêm đông,đêm hôm,đêm khuya,đêm ngày,đêm tối,đêm trắng,đêm trường
đếm ngược,đếm tiền,đến nơi,đến thăm,đền bù,đền đáp,đền ơn,đền thờ,đền tội
đi bộ,đi chơi,đi chợ,đi dạo,đi đầu,đi đôi,đi đứng,đi học,đi lại,đi làm,đi ngang,đi ngủ,đi qua,đi thi,đi về
địa bàn,địa cầu,địa chất,địa chỉ,địa chính,địa danh,địa đạo,địa điểm,địa hình,địa linh,địa lý,địa ngục,địa ốc,địa phương,địa thế,địa tầng,địa vị,địa chấn
đích danh,đích đến,đích thực,đích thân,đích tôn,đích xác
điểm báo,điểm chuẩn,điểm danh,điểm dừng,điểm hẹn,điểm nhấn,điểm nóng,điểm số,điểm tâm,điểm tin,điểm tựa,điểm yếu
điên cuồng,điên đảo,điên đầu,điên khùng,điên loạn,điên rồ,điền địa,điền kinh,điền trang,điền viên
điện ảnh,điện áp,điện báo,điện cực,điện cơ,điện dung,điện đàm,điện giải,điện hạt,điện hoa,điện kế,điện lực,điện máy,điện năng,điện quang,điện tâm,điện thoại,điện tích,điện tín,điện toán,điện trở,điện tử,điện trường
điều chỉnh,điều dưỡng,điều độ,điều động,điều hành,điều hòa,điều kiện,điều khoản,điều lệ,điều phối,điều tra,điều trị,điều ước,điều khiển
điêu khắc,điêu linh,điêu luyện,điêu ngoa,điêu tàn,điêu đứng
đỉnh cao,đỉnh điểm,đỉnh núi,định cư,định dạng,định danh,định giá,định hình,định hướng,định kiến,định kỳ,định luật,định lượng,định lý,định mệnh,định mức,định nghĩa,định số,định tâm,định thần,định thời,định tính,định vị
đo đạc,đo lường,đo ni,đo sáng,đo ván,đỏ au,đỏ chót,đỏ đen,đỏ gay,đỏ hỏn,đỏ lừ,đỏ mặt,đỏ ối,đỏ rực,đỏ thắm
đoàn kết,đoàn quân,đoàn tụ,đoàn thể,đoàn viên,đoán biết,đoán chừng,đoán định,đoán mò,đoán nhận,đoán trước
đoản kiếm,đoản khúc,đoản mệnh,đoản văn,đoạn kết,đoạn tuyệt,đoạn trường
đói bụng,đói kém,đói khát,đói khổ,đói lòng,đói nghèo,đòi hỏi,đòi nợ
đón chào,đón chờ,đón đầu,đón đưa,đón nhận,đón tiếp,đón xuân
đóng băng,đóng góp,đóng gói,đóng khung,đóng kịch,đóng phim,đóng tàu,đóng thuế,đóng vai
đồ án,đồ ăn,đồ cổ,đồ cúng,đồ chơi,đồ đạc,đồ dùng,đồ gỗ,đồ họa,đồ hộp,đồ lễ,đồ lót,đồ nghề,đồ ngọt,đồ nướng,đồ uống,đồ sộ,đồ thị
đổ bể,đổ bộ,đổ lỗi,đổ máu,đổ mồ,đổ nát,đổ nợ,đổ sông,đổ vỡ,đổ xăng
độ ẩm,độ cao,độ chín,độ cứng,độ dài,độ dày,độ dốc,độ lớn,độ lượng,độ mạnh,độ nét,độ pH,độ rộng,độ sâu,độ tuổi
độc ác,độc bản,độc bước,độc chiếm,độc chiêu,độc đoán,độc đáo,độc giả,độc hại,độc hành,độc lập,độc nhất,độc quyền,độc tài,độc thân,độc thoại,độc tôn,độc tố,độc tấu
đôi bạn,đôi bên,đôi bờ,đôi chân,đôi co,đôi dép,đôi đũa,đôi giày,đôi khi,đôi lứa,đôi mắt,đôi môi,đôi tai,đôi tay,đôi vai
đồi núi,đồi thông,đổi chác,đổi đời,đổi mới,đổi thay,đổi tiền,đổi trả,đổi ý
đối ẩm,đối chất,đối chiếu,đối cực,đối diện,đối đáp,đối đãi,đối đầu,đối kháng,đối lập,đối mặt,đối ngoại,đối nội,đối phó,đối phương,đối sách,đối sánh,đối tác,đối thoại,đối thủ,đối trọng,đối tượng,đối xử,đối xứng
đội bóng,đội hình,đội mũ,đội ngũ,đội trưởng,đội tuyển,đội viên
đôn đốc,đôn hậu,đồn biên,đồn đại,đồn điền,đồn thổi,đồn trú,đốn củi,đốn hạ,đốn mạt
đông lạnh,đông đảo,đông đúc,đông dương,đông cứng,đông lạnh,đông nam,đông phương,đông tây,đông trùng,đông vui,đông y
đồng âm,đồng bào,đồng bằng,đồng cảm,đồng chí,đồng dạng,đồng diễn,đồng điệu,đồng đội,đồng hành,đồng hồ,đồng hương,đồng cảm,đồng khởi,đồng lòng,đồng minh,đồng môn,đồng nghĩa,đồng nghiệp,đồng nhất,đồng nội,đồng phục,đồng quê,đồng tâm,đồng thanh,đồng thời,đồng thuận,đồng tiền,đồng tình,đồng tính,đồng ý
động cơ,động đất,động đậy,động kinh,động lực,động mạch,động năng,động phòng,động thái,động tâm,động tĩnh,động từ,động vật,động viên
đời người,đời sống,đời thường,đời xưa,đợi chờ,đơn âm,đơn bào,đơn côi,đơn cử,đơn điệu,đơn độc,đơn giản,đơn giá,đơn hàng,đơn lập,đơn lẻ,đơn phương,đơn sơ,đơn thuần,đơn thức,đơn từ,đơn vị
đờn ca,đỡ đần,đỡ đầu,đỡ đẻ,đỡ lời,đỡ đạn
đủ đầy,đủ dùng,đủ sức,đùa cợt,đùa giỡn,đùa nghịch,đùa vui
đua đòi,đua nhau,đua thuyền,đua xe,đũa bếp,đũa cả,đũa tre
đúc kết,đúc khuôn,đúc tượng,đục khoét,đục lỗ,đục ngầu,đục nước
đùi gà,đùi lợn,đùn đẩy,đun nấu,đun sôi,đúng đắn,đúng giờ,đúng hạn,đúng lúc,đúng mức,đúng mực,đúng sai
đuôi cá,đuôi chồn,đuôi công,đuôi mắt,đuôi ngựa,đuôi sam,đuổi bắt,đuổi hình,đuổi kịp,đuổi theo,đuổi việc
đưa đẩy,đưa đón,đưa đường,đưa ra,đưa tay,đưa thư,đưa tin,đưa tiễn,đưa vào
đức độ,đức hạnh,đức tin,đức tính,đức trọng
đứng bóng,đứng đầu,đứng đắn,đứng hình,đứng lớp,đứng mũi,đứng ngồi,đứng tên,đứng tuổi,đứng vững
được giá,được lòng,được mùa,được phép,được thế,được việc
đường băng,đường biên,đường bộ,đường cao,đường chỉ,đường chéo,đường cong,đường dây,đường đi,đường đời,đường kính,đường lối,đường mật,đường nét,đường ống,đường phèn,đường phố,đường ray,đường sắt,đường sống,đường thẳng,đường thủy,đường tròn,đường trường,đường về,đường xá
em bé,em gái,em họ,em nhỏ,em trai,em út,êm ái,êm đềm,êm dịu,êm ru,êm tai,êm thấm,êm xuôi
eo biển,eo hẹp,eo thon,ép buộc,ép dầu,ép giá,ép nước,ép uổng,ép duyên
gà chọi,gà con,gà đồi,gà luộc,gà mái,gà nướng,gà rán,gà rừng,gà tây,gà tre,gà trống
gã khờ,gái đẹp,gái gọi,gái quê,gái tân,gái út,gái xinh
gãi đầu,gãi ngứa,gãi tai,gai góc,gai ốc,gan dạ,gan góc,gan lì,gan mật,gan ruột
gắn bó,gắn kết,gắn liền,gắn mác,gặp gỡ,gặp mặt,gặp may,gặp nạn
gần gũi,gần kề,gần như,gần xa,gấp bội,gấp đôi,gấp gáp,gấp rút,gập ghềnh
gấu bông,gấu trúc,gấu trắng,gấu xám,gây án,gây gỗ,gây gổ,gây hại,gây mê,gây quỹ,gây rối,gây sự,gây tê,gây thương
gãy cánh,gãy đổ,gãy gọn,gãy xương,gậy gộc,gậy gậy
ghé mắt,ghé qua,ghé thăm,ghe thuyền,ghế băng,ghế đá,ghế gỗ,ghế nóng,ghế xếp
ghép đôi,ghép hình,ghép nhạc,ghép nối,ghép từ,ghép vần,ghét bỏ,ghê gớm,ghê rợn,ghê sợ,ghê tởm
ghi âm,ghi bàn,ghi chép,ghi chú,ghi công,ghi danh,ghi điểm,ghi hình,ghi nhận,ghi nhớ,ghi sổ,ghi tâm,ghi tạc
gia đình,gia bảo,gia cảnh,gia cầm,gia chánh,gia chủ,gia công,gia cố,gia cư,gia dụng,gia đạo,gia giáo,gia hạn,gia nhập,gia nhân,gia phả,gia phong,gia sản,gia súc,gia sư,gia tăng,gia thế,gia tộc,gia tốc,gia trưởng,gia vị
già cả,già dặn,già đời,già làng,già nua,già trẻ,giả bộ,giả danh,giả dối,giả định,giả sử,giả tạo,giả thiết,giả thuyết,giả trang,giả vờ
giá bán,giá cả,giá đỗ,giá lạnh,giá gốc,giá rét,giá sách,giá thành,giá trị,giá vé,giá vốn
giải bày,giải cứu,giải đáp,giải độc,giải đua,giải hạn,giải hòa,giải khát,giải khuây,giải mã,giải ngân,giải nghệ,giải nghĩa,giải nhiệt,giải pháp,giải phóng,giải quyết,giải tán,giải thích,giải thể,giải thưởng,giải tỏa,giải toán,giải trí,giải trình
giảm án,giảm béo,giảm biên,giảm cân,giảm giá,giảm nhẹ,giảm phát,giảm sút,giảm tải,giảm thiểu,giảm tốc
giám định,giám đốc,giám hộ,giám khảo,giám mục,giám sát,giám thị
gian ác,gian dối,gian khổ,gian lận,gian nan,gian ngoan,gian phòng,gian tà,gian tham,gian thương,gian truân,gian xảo
giản dị,giản đơn,giản lược,giản thể,giản tiện,gián đoạn,gián điệp,gián tiếp
giang hồ,giang sơn,giảng bài,giảng dạy,giảng đường,giảng giải,giảng hòa,giảng sư,giảng viên
giao ban,giao bóng,giao cảm,giao cấu,giao dịch,giao du,giao điểm,giao động,giao diện,giao hàng,giao hảo,giao hẹn,giao hòa,giao hợp,giao hữu,giao kết,giao kèo,giao lưu,giao lộ,giao mùa,giao nộp,giao nhận,giao phối,giao quyền,giao tế,giao thông,giao thừa,giao thương,giao tiếp,giao tranh,giao ước
giáo án,giáo chủ,giáo cụ,giáo dục,giáo dân,giáo đường,giáo điều,giáo hoàng,giáo hội,giáo huấn,giáo khoa,giáo lý,giáo phái,giáo phẩm,giáo sinh,giáo sư,giáo trình,giáo viên,giáo xứ
giáp mặt,giáp ranh,giáp sắt,giáp Tết,giáp trụ,giàu có,giàu đẹp,giàu mạnh,giàu sang,giàu sụ
giày dép,giày da,giày tây,giày vải,giấy bạc,giấy báo,giấy bóng,giấy khen,giấy mời,giấy nhám,giấy phép,giấy tờ,giấy trắng,giấy vệ
giấc mộng,giấc mơ,giấc ngủ,giấc nồng,giấc trưa,giận dỗi,giận dữ,giận hờn,giận tím
giấu giếm,giấu kín,giấu mặt,giấu nhẹm,giấu tên
gieo giống,gieo hạt,gieo mầm,gieo neo,gieo rắc,gieo vần
giếng cổ,giếng khơi,giếng khoan,giếng nước,giếng trời
giết chóc,giết hại,giết mổ,giết người,giết thời
gió bấc,gió biển,gió chướng,gió đông,gió heo,gió lạnh,gió lào,gió lốc,gió lùa,gió mát,gió mùa,gió nam,gió tây,gió thoảng,gió xoáy
giỏ hoa,giỏ quà,giỏ sách,giỏ xách,giỏi giang,giọng ca,giọng điệu,giọng hát,giọng nói
giọt lệ,giọt máu,giọt mưa,giọt nước,giọt sương,giọt vàng
giờ giấc,giờ học,giờ làm,giờ phút,giờ vàng,giờ đây
giới hạn,giới thiệu,giới tính,giới trẻ,giới luật,giới nghiêm
giữ gìn,giữ giá,giữ lời,giữ mình,giữ nguyên,giữ sức,giữ tiếng,giữ vững
giữa chừng,giữa đêm,giữa đường,giữa trưa,giúp đỡ,giúp sức,giúp việc,giúp ích
góc cạnh,góc độ,góc khuất,góc nhìn,góc phố,góc vuông
gọi điện,gọi đò,gọi hồn,gọi mời,gọi tên,gọi vốn
gọn gàng,gọn ghẽ,gọn gẽ,gọn lẹ,gọn nhẹ,góp công,góp gió,góp mặt,góp phần,góp quỹ,góp sức,góp vốn,góp ý
gốc gác,gốc rễ,gốc tích,gối đầu,gối ôm,gội đầu,gốm sứ,gỗ lim,gỗ mun,gỗ quý,gỗ sồi,gỗ tếch
gợi cảm,gợi chuyện,gợi đòn,gợi hứng,gợi mở,gợi nhớ,gợi tình,gợi ý
gửi gắm,gửi hàng,gửi lời,gửi tiền,gửi thư,gửi xe,gừng cay,gừng gió,gương cầu,gương mặt,gương mẫu,gương sáng,gương soi
hà nội,hà mã,hà tiên,hà tĩnh,hạ bàn,hạ bệ,hạ cánh,hạ chí,hạ cờ,hạ đẳng,hạ giá,hạ giới,hạ lệnh,hạ lưu,hạ màn,hạ mình,hạ nghị,hạ nhiệt,hạ sát,hạ sĩ,hạ tầng,hạ thủ,hạ thủy,hạ thổ,hạ uy,hạ viện
hài cốt,hài hước,hài hòa,hài kịch,hài lòng,hài nhi,hải âu,hải cảng,hải đăng,hải đảo,hải đội,hải dương,hải lý,hải mã,hải ngoại,hải phận,hải quân,hải sản,hải tặc,hải trình,hải vận
hãi hùng,hại điện,hại não,hại người,hại thân
ham ăn,ham chơi,ham học,ham hố,ham muốn,ham thích,ham vui
hàm chứa,hàm dưỡng,hàm ếch,hàm hồ,hàm hương,hàm lượng,hàm nghĩa,hàm răng,hàm số,hàm ý
hàn gắn,hàn huyên,hàn lâm,hàn mặc,hàn nhiệt,hàn quốc,hàn sĩ,hàn the,hàn vi
hạn chót,hạn chế,hạn định,hạn hán,hạn hẹp,hạn kỳ,hạn mức,hạn ngạch
hang cùng,hang động,hang hốc,hang ổ,hàng hóa,hàng hiệu,hàng không,hàng loạt,hàng ngày,hàng ngũ,hàng năm,hàng tháng,hàng tuần,hàng xóm,hàng đầu
hạng mục,hạng nhất,hạng sang,hạng trung,hành binh,hành chính,hành cung,hành động,hành hạ,hành hình,hành hương,hành khất,hành khách,hành khúc,hành lang,hành lý,hành nghề,hành pháp,hành phi,hành quân,hành sự,hành thiện,hành tinh,hành trình,hành tung,hành tỏi,hành xử,hành vi
hạnh nhân,hạnh ngộ,hạnh phúc,hào hoa,hào hứng,hào kiệt,hào môn,hào nhoáng,hào phóng,hào quang,hào sảng
hảo cảm,hảo hạn,hảo hạng,hảo hữu,hảo tâm,háo danh,háo hức,háo sắc,háo thắng
hát bội,hát chèo,hát dặm,hát đối,hát hò,hát lót,hát nhép,hát ru,hát rong,hát tuồng,hát xẩm,hát xoan
hạt bụi,hạt cát,hạt điều,hạt đậu,hạt giống,hạt tiêu,hạt nhân,hạt sen,hạt mưa,hạt sương,hạt hướng
hay biết,hay chữ,hay ho,hay là,hay nói,hay quên,hãy còn,hắc ám,hắc bạch,hắc đạo,hắc lào,hắc long
hầm hố,hầm mỏ,hầm nóng,hầm rượu,hầm xương,hậm hực,hân hoan,hân hạnh
hấp dẫn,hấp diêm,hấp hối,hấp nhiệt,hấp thụ,hấp thu,hấp tấp,hấp hơi
hầu bao,hầu cận,hầu hạ,hầu hết,hầu như,hầu tước,hậu bối,hậu cần,hậu cung,hậu duệ,hậu đậu,hậu đãi,hậu đài,hậu đỗ,hậu Giang,hậu họa,hậu hĩnh,hậu kỳ,hậu phương,hậu quả,hậu sinh,hậu sự,hậu thế,hậu thuẫn,hậu trường,hậu vệ
hèn chi,hèn hạ,hèn mọn,hèn nhát,hèn yếu,hẹn hò,hẹn ước,hẹn gặp,héo hon,héo úa,héo tàn,héo khô
hệ lụy,hệ quả,hệ số,hệ sinh,hệ thống,hệ thức,hệ trọng
hiếm có,hiếm gặp,hiếm hoi,hiếm muộn,hiếm thấy
hiền dịu,hiền hòa,hiền hậu,hiền lành,hiền lương,hiền nhân,hiền sĩ,hiền tài,hiền thảo,hiền thê,hiền triết
hiển đạt,hiển hách,hiển hiện,hiển linh,hiển nhiên,hiển thị,hiển vi,hiển vinh
hiến dâng,hiến kế,hiến máu,hiến pháp,hiến tặng,hiến tế,hiện đại,hiện diện,hiện hành,hiện hình,hiện hữu,hiện kim,hiện nguyên,hiện nay,hiện tại,hiện thân,hiện thực,hiện trường,hiện tượng,hiện vật
hiếp đáp,hiệp định,hiệp hội,hiệp khách,hiệp lực,hiệp nghĩa,hiệp nghị,hiệp sĩ,hiệp thương,hiệp ước
hiếu chiến,hiếu danh,hiếu đễ,hiếu động,hiếu học,hiếu khách,hiếu kỳ,hiếu lễ,hiếu nghĩa,hiếu sinh,hiếu thảo,hiếu thắng,hiếu trung
hiểu biết,hiểu lầm,hiểu nhầm,hiểu rõ,hiểu thấu,hiệu đính,hiệu lệnh,hiệu lực,hiệu năng,hiệu quả,hiệu sách,hiệu suất,hiệu trưởng,hiệu ứng
hình ảnh,hình bóng,hình cầu,hình chiếu,hình dung,hình dạng,hình hài,hình học,hình hộp,hình khối,hình lập,hình nộm,hình phạt,hình sự,hình thành,hình thể,hình thù,hình thức,hình tượng,hình tròn,hình vuông
họ hàng,họ tên,họ tộc,họa báo,họa bì,họa mi,họa phẩm,họa tiết,họa sĩ,họa vô
hoa ban,hoa bỉ,hoa bưởi,hoa cau,hoa cúc,hoa dâm,hoa dại,hoa đào,hoa đăng,hoa điệp,hoa gấm,hoa giấy,hoa hậu,hoa hồng,hoa hướng,hoa khôi,hoa lan,hoa lệ,hoa loa,hoa lý,hoa mai,hoa màu,hoa mỹ,hoa ngọc,hoa nhài,hoa phượng,hoa quả,hoa sen,hoa súng,hoa sữa,hoa tay,hoa tiêu,hoa trà,hoa tulip,hoa văn,hoa viên
hòa bình,hòa âm,hòa ca,hòa dịu,hòa đồng,hòa giải,hòa hợp,hòa khí,hòa mình,hòa nhạc,hòa nhã,hòa nhập,hòa quyện,hòa sắc,hòa tấu,hòa tan,hòa thuận,hòa ước
hỏa hoạn,hỏa lực,hỏa lò,hỏa mai,hỏa mù,hỏa ngục,hỏa pháo,hỏa tốc,hỏa tiễn,hỏa táng
hóa chất,hóa công,hóa đơn,hóa giải,hóa học,hóa hợp,hóa kiếp,hóa lỏng,hóa mỹ,hóa nghiệm,hóa nhựa,hóa phẩm,hóa sinh,hóa thân,hóa thạch,hóa trang,hóa trị,hóa vàng
hoài bão,hoài cổ,hoài công,hoài niệm,hoài nghi,hoài vọng
hoàn cảnh,hoàn cầu,hoàn công,hoàn chỉnh,hoàn hảo,hoàn hồn,hoàn lương,hoàn mỹ,hoàn nguyên,hoàn thành,hoàn thiện,hoàn tiền,hoàn toàn,hoàn trả,hoàn tục,hoàn vũ
hoán cải,hoán đổi,hoán vị,hoan ca,hoan hỉ,hoan hô,hoan lạc,hoan nghênh,hoạn nạn,hoạn quan
hoang dã,hoang dại,hoang đàng,hoang đảo,hoang đường,hoang mang,hoang phế,hoang phí,hoang sơ,hoang tàn,hoang tưởng,hoang vu,hoang vắng
hoàng bào,hoàng cung,hoàng cực,hoàng đế,hoàng đạo,hoàng gia,hoàng hậu,hoàng hôn,hoàng kim,hoàng lan,hoàng lăng,hoàng liên,hoàng mai,hoàng nam,hoàng ngọc,hoàng phát,hoàng đế,hoàng phi,hoàng sa,hoàng thái,hoàng thành,hoàng tộc,hoàng tử,hoàng yến
hoạt bát,hoạt chất,hoạt động,hoạt hình,hoạt họa,hoạt huyết,hoạt kê,hoạt lực,hoạt ngôn,hoạt náo,hoạt tính,hoạt tử
học bạ,học bổng,học cụ,học đường,học giả,học hàm,học hỏi,học kỳ,học lực,học liệu,học nhóm,học phí,học phần,học sinh,học sĩ,học tập,học thuật,học thuyết,học thức,học trò,học vấn,học vị,học viện,học viên
hỏi đáp,hỏi han,hỏi thăm,hỏi tội,hỏi ý,hòm phiếu,hòm thư,hòm vàng,hòn đảo,hòn đá,hòn ngọc,hòn non
hóng gió,hóng hớt,hóng mát,hóng tin,họp báo,họp chợ,họp lớp,họp mặt,họp nhóm
hồ bơi,hồ cá,hồ đồ,hồ gươm,hồ hởi,hồ ly,hồ lô,hồ nghi,hồ nước,hồ sơ,hồ tây,hồ tiêu,hồ xuân
hổ báo,hổ danh,hổ mang,hổ phách,hổ thẹn,hổ trợ,hộ chiếu,hộ công,hộ khẩu,hộ mệnh,hộ pháp,hộ sinh,hộ tống,hộ vệ
hồi âm,hồi báo,hồi sinh,hồi ức,hồi hộp,hồi hương,hồi ký,hồi kết,hồi phục,hồi quy,hồi sức,hồi tâm,hồi tưởng,hồi xuân
hội chợ,hội chứng,hội đồng,hội đàm,hội diễn,hội hè,hội họa,hội kiến,hội nghị,hội ngộ,hội nhập,hội quán,hội thảo,hội thi,hội thoại,hội tụ,hội trường,hội viên,hội ý
hôn lễ,hôn mê,hôn nhân,hôn phối,hôn quân,hôn sự,hôn thê,hôn ước
hồn ma,hồn nhiên,hồn phách,hồn quê,hồn thiêng,hồn vía,hỗn chiến,hỗn độn,hỗn hợp,hỗn láo,hỗn loạn,hỗn mang,hỗn tạp
hồng ân,hồng bao,hồng cầu,hồng đào,hồng hào,hồng hạc,hồng hoa,hồng lâu,hồng lĩnh,hồng môn,hồng ngoại,hồng nhan,hồng nhung,hồng phát,hồng phấn,hồng quân,hồng tâm,hồng thủy,hồng trần,hồng xiêm
hộp đen,hộp đêm,hộp giấy,hộp nhạc,hộp quà,hộp số,hộp thư
hơi ấm,hơi thở,hơi men,hơi nước,hơi sương,hợp âm,hợp cách,hợp chất,hợp chuẩn,hợp đồng,hợp gu,hợp hiến,hợp khẩu,hợp kim,hợp lệ,hợp lực,hợp lý,hợp lưu,hợp nhất,hợp pháp,hợp quân,hợp số,hợp sức,hợp tác,hợp thành,hợp thời,hợp thức,hợp tình,hợp xướng,hợp ý
huấn luyện,huấn thị,huấn từ,huân chương,hùng anh,hùng biện,hùng ca,hùng cường,hùng dũng,hùng hậu,hùng hồn,hùng mạnh,hùng tâm,hùng tráng,hùng vĩ,hùng vương
hung ác,hung bạo,hung dữ,hung hăng,hung hãn,hung khí,hung thủ,hung thần,hung tin
huy chương,huy động,huy hiệu,huy hoàng,hủy bỏ,hủy diệt,hủy hoại,hủy ngang,hủy ước
huyền ảo,huyền bí,huyền diệu,huyền học,huyền môn,huyền sử,huyền thoại,huyền tích,huyền vi
huyết áp,huyết cầu,huyết dịch,huyết học,huyết lệ,huyết mạch,huyết quản,huyết sắc,huyết thanh,huyết thống,huyết tương,huyết vụ
hư ảo,hư cấu,hư danh,hư đốn,hư hao,hư hỏng,hư không,hư vô,hư vinh,hư thực
hưng phấn,hưng thịnh,hưng vượng,hứng chí,hứng khởi,hứng thú
hương án,hương hoa,hương khói,hương liệu,hương lúa,hương lửa,hương sắc,hương thơm,hương vị
hưởng ứng,hưởng lạc,hưởng lộc,hưởng phúc,hưởng thọ,hưởng thụ
hướng dẫn,hướng dương,hướng đạo,hướng ngoại,hướng nghiệp,hướng nội,hướng tâm,hướng thiện
hữu cơ,hữu dụng,hữu duyên,hữu hạn,hữu hiệu,hữu ích,hữu nghị,hữu tình,hữu hình
hy hữu,hy sinh,hy vọng,hỷ sự,hỷ tín
im ắng,im bặt,im hơi,im lặng,im lìm,im phăng,im ỉm
in ấn,in đậm,in hoa,in nghiêng,in sao,in màu
ít ỏi,ít nhiều,ích kỷ,ích lợi,ích mẫu,ích nước
kẻ cả,kẻ cắp,kẻ cướp,kẻ địch,kẻ thù,kẻ trộm,kẻ xấu
kế hoạch,kế nghiệp,kế nhiệm,kế sách,kế thừa,kế tiếp,kế toán,kế vị
kể chuyện,kể công,kể lể,kể tên,kệ sách,kệ thây
kém cỏi,kém may,kém sắc,kèm cặp,kèm theo,kem đánh,kem tươi,kem chống
kèn đồng,kèn lá,kèn sáo,kèn trống,kén cá,kén chọn,kén rể,kén tằm
keo kiệt,keo sơn,keo dán,keo lụa,kéo dài,kéo co,kéo cày,kéo lê,kéo lùi,kéo theo,kẹo bông,kẹo cao,kẹo dẻo,kẹo kéo,kẹo mút,kẹo ngọt
kết án,kết bạn,kết cấu,kết cục,kết duyên,kết đoàn,kết giao,kết hôn,kết hợp,kết liễu,kết luận,kết nạp,kết nghĩa,kết nối,kết quả,kết thúc,kết tinh,kết tủa,kết tụ,kết ước
kêu ca,kêu cứu,kêu gào,kêu gọi,kêu la,kêu oan,kêu trời,kêu vang
khả ái,khả dĩ,khả kính,khả năng,khả nghi,khả quan,khả thi,khả ố
khá giả,khá khen,khác biệt,khác lạ,khác nhau,khác thường,khác xưa
khách bộ,khách hàng,khách khứa,khách mời,khách quan,khách sạn,khách sáo,khách thơ,khách vãng
khai báo,khai bút,khai cuộc,khai giảng,khai hóa,khai hoang,khai hội,khai hỏa,khai khẩn,khai mạc,khai mở,khai phá,khai phóng,khai quang,khai quật,khai sinh,khai tâm,khai thác,khai thông,khai trương,khai trừ,khai tử,khai vị,khai xuân
khái niệm,khái quát,khám bệnh,khám nghiệm,khám phá,khám xét,khảm trai,khan hiếm,khăn giấy,khăn gấm,khăn len,khăn mặt,khăn quàng,khăn rằn,khăn tay,khăn trải
khán đài,khán giả,khán phòng,kháng án,kháng chiến,kháng cự,kháng nghị,kháng sinh,kháng thể,kháng viêm
khát khao,khát máu,khát nước,khát vọng,khắc cốt,khắc khổ,khắc nghiệt,khắc phục,khắc sâu,khắc tinh
khắp nơi,khắp chốn,khắt khe,khâu vá,khẩu chiến,khẩu cung,khẩu hiệu,khẩu lệnh,khẩu phần,khẩu súng,khẩu trang,khẩu vị
khéo léo,khéo mồm,khéo tay,khen chê,khen ngợi,khen thưởng
khí chất,khí công,khí cụ,khí đốt,khí động,khí giới,khí hậu,khí huyết,khí khái,khí lực,khí nén,khí phách,khí quyển,khí sắc,khí thế,khí tiết,khí tượng,khí áp
khích lệ,khích bác,khích động,khích tướng,khiêm cung,khiêm nhường,khiêm tốn
khiến cho,khiên giáo,khiêu chiến,khiêu dâm,khiêu khích,khiêu vũ
khó chịu,khó khăn,khó lòng,khó nghe,khó nhọc,khó nói,khó xử,khó tính,khó thở
kho bạc,kho báu,kho bãi,kho hàng,kho tàng,kho vận,khoa bảng,khoa cử,khoa học,khoa mục,khoa trương
khóa học,khóa kéo,khóa luận,khóa miệng,khóa sổ,khóa tay,khóa trái,khóa từ
khoai lang,khoai môn,khoai mỡ,khoai sọ,khoai tây,khoái cảm,khoái chí,khoái khẩu,khoái lạc,khoái trá
khoan dung,khoan hồng,khoan khoái,khoan nhượng,khoan thai,khoản mục,khoản vay
khoảng cách,khoảng không,khoảng lặng,khoảng trống,khoảnh khắc,khoáng chất,khoáng đạt,khoáng sản
khóc lóc,khóc mướn,khóc nhè,khóc ròng,khóc thầm,khóc than
khỏe khoắn,khỏe mạnh,khỏe re,khói bụi,khói lửa,khói sương,khói thuốc
khô cằn,khô cứng,khô hanh,khô héo,khô khan,khô mực,khô ráo,khô rốc
khổ ải,khổ chủ,khổ cực,khổ đau,khổ hạnh,khổ hình,khổ luyện,khổ nạn,khổ não,khổ sai,khổ sở,khổ tâm
khôi hài,khôi nguyên,khôi ngô,khôi phục,khối lượng,khối óc,khối u
khôn khéo,khôn lớn,khôn lanh,khôn ngoan,khôn ranh,không gian,không khí,không lực,không phận,không quân,không trung,không tưởng
khủng bố,khủng hoảng,khủng khiếp,khủng long,khuôn khổ,khuôn mặt,khuôn mẫu,khuôn phép,khuôn viên
khuyến cáo,khuyến khích,khuyến mãi,khuyến nghị,khuyến nông,khuyến học,khuyên bảo,khuyên can,khuyên giải,khuyên nhủ,khuyên răn,khuyên tai
khuyết danh,khuyết điểm,khuyết tật,khuất bóng,khuất lấp,khuất mắt,khuất núi,khuất phục,khuất tất
kiếm ăn,kiếm chác,kiếm chuyện,kiếm hiệp,kiếm khách,kiếm pháp,kiếm sống,kiếm tiền,kiếm thuật
kiểm chứng,kiểm điểm,kiểm duyệt,kiểm định,kiểm kê,kiểm lâm,kiểm nghiệm,kiểm phiếu,kiểm sát,kiểm soát,kiểm toán,kiểm tra
kiên cố,kiên cường,kiên định,kiên gan,kiên nhẫn,kiên quyết,kiên tâm,kiên trì,kiên trung
kiến nghị,kiến tạo,kiến thiết,kiến thức,kiến trúc,kiện toàn,kiện tụng,kiện tướng
kiếp nạn,kiếp người,kiếp sau,kiếp trước,kiệt quệ,kiệt sức,kiệt tác,kiệt xuất
kiêu căng,kiêu hãnh,kiêu hùng,kiêu kỳ,kiêu ngạo,kiêu sa,kiều bào,kiều diễm,kiều nữ,kiểu cách,kiểu dáng,kiểu mẫu
kim băng,kim chỉ,kim cổ,kim cương,kim đan,kim đồng,kim giờ,kim hoàn,kim khâu,kim loại,kim ngân,kim phút,kim tiền,kim tinh,kim tự
kín đáo,kín cổng,kín kẽ,kín miệng,kín mít,kín tiếng
kinh điển,kinh doanh,kinh đô,kinh động,kinh hãi,kinh hoàng,kinh hãi,kinh khủng,kinh kịch,kinh lạc,kinh luân,kinh ngạc,kinh nghiệm,kinh nguyệt,kinh phí,kinh sách,kinh sư,kinh tài,kinh tế,kinh thành,kinh tuyến,kinh văn,kinh viện
kính cẩn,kính chào,kính chúc,kính cận,kính gửi,kính hiển,kính lúp,kính mắt,kính mến,kính nể,kính phục,kính râm,kính thưa,kính trọng,kính yêu
kịp lúc,kịp thời,kịp tiến,kỳ ảo,kỳ công,kỳ cựu,kỳ diệu,kỳ duyên,kỳ đà,kỳ đài,kỳ dị,kỳ vọng,kỳ hạn,kỳ hoa,kỳ hương,kỳ lạ,kỳ lân,kỳ ngộ,kỳ nhông,kỳ phùng,kỳ quan,kỳ quái,kỳ quặc,kỳ tài,kỳ thạch,kỳ thị,kỳ thú,kỳ tích,kỳ vĩ
kỹ càng,kỹ lưỡng,kỹ năng,kỹ nghệ,kỹ nữ,kỹ sư,kỹ thuật,kỹ tính,kỷ cương,kỷ lục,kỷ luật,kỷ nguyên,kỷ niệm,kỷ vật
ký gửi,ký họa,ký kết,ký ức,ký hiệu,ký giả,ký lục,ký mật,ký name,ký quỹ,ký sinh,ký sự,ký tá,ký tên,ký thác,ký túc
la bàn,la hét,la lối,la mắng,la ó,lá bài,lá bùa,lá cải,lá cờ,lá đơn,lá gan,lá hoa,lá lốt,lá mơ,lá ngón,lá phổi,lá sen,lá số,lá thư,lá trà,lá xanh
lạ lẫm,lạ lùng,lạ mắt,lạ mặt,lạ tai,lạ thường,lạc bước,lạc đề,lạc điệu,lạc đường,lạc hậu,lạc hồn,lạc loài,lạc lối,lạc quan,lạc rang,lạc thú,lạc trôi,lạc xưởng
lãi ròng,lãi suất,lái buôn,lái đò,lái tàu,lái xe,lại gần,lại quả,lại sức
làm ăn,làm bạn,làm biếng,làm chủ,làm công,làm duyên,làm giàu,làm gương,làm hàng,làm lễ,làm loạn,làm màu,làm mới,làm ngơ,làm nhục,làm nũng,làm ơn,làm phép,làm phiền,làm phúc,làm quá,làm quen,làm ruộng,làm sao,làm thuê,làm tình,làm toán,làm trò,làm việc,làm vui
lạm dụng,lạm phát,lạm quyền,lan can,lan man,lan tỏa,lan truyền
làn da,làn điệu,làn gió,làn khói,làn mây,làn môi,làn nước,làn sóng,làn sương
làng bản,làng mạc,làng nghề,làng quê,làng văn,làng xóm
lãng du,lãng đãng,lãng mạn,lãng phí,lãng quên,lãng tử,lãng xẹt
lạnh buốt,lạnh cóng,lạnh căm,lạnh gáy,lạnh giá,lạnh lẽo,lạnh lùng,lạnh ngắt,lạnh nhạt,lạnh toát
lãnh án,lãnh đạo,lãnh địa,lãnh hải,lãnh hội,lãnh lương,lãnh sự,lãnh thổ,lãnh tụ
lao công,lao đao,lao động,lao lực,lao phổi,lao tâm,lao tù,lao xao
lão hóa,lão làng,lão luyện,lão nông,lão nhân,lão sư,lão thành,lão tướng
lắp đặt,lắp ghép,lắp ráp,lập công,lập dị,lập đàn,lập đông,lập hạ,lập hiến,lập kế,lập nghiệp,lập pháp,lập phương,lập quốc,lập thân,lập thu,lập trình,lập trường,lập tức,lập xuân
lâu bền,lâu đài,lâu dài,lâu đời,lâu la,lâu năm,lâu ngày,lẩu dê,lẩu gà,lẩu hải,lẩu mắm,lẩu nấm,lẩu thái
lễ cưới,lễ độ,lễ đài,lễ đường,lễ giáo,lễ hội,lễ nghi,lễ nghĩa,lễ phép,lễ phục,lễ tân,lễ tang,lễ tết,lễ vật
lệ phí,lệ thuộc,lệ thường,lẽ nào,lẽ phải,lẽ sống,lẽ thường
lên án,lên bờ,lên cơn,lên chức,lên dây,lên đỉnh,lên đời,lên đường,lên giá,lên hương,lên lớp,lên men,lên ngôi,lên tiếng,lên xe
lịch lãm,lịch sử,lịch sự,lịch thiệp,lịch trình,lịch duyệt
liên bang,liên chi,liên danh,liên đới,liên đoàn,liên đội,liên gia,liên hệ,liên hiệp,liên hoan,liên hoàn,liên hợp,liên kết,liên khúc,liên lạc,liên minh,liên ngành,liên quan,liên quân,liên thanh,liên thành,liên thông,liên tiếp,liên tục,liên tưởng,liên tỉnh,liên xô
liều lĩnh,liều lượng,liều mạng,liều mình,liều thuốc
liệu cơm,liệu pháp,liệu trình,liệu chừng
linh cảm,linh cữu,linh diệu,linh dương,linh đàn,linh đan,linh đình,linh động,linh hoạt,linh hồn,linh khuyển,linh khí,linh kiện,linh mục,linh miêu,linh nghiệm,linh nhân,linh sơn,linh thiêng,linh thú,linh tính,linh tinh,linh ứng,linh vật
lĩnh hội,lĩnh lương,lĩnh nam,lĩnh thưởng,lĩnh vực
lính chiến,lính chì,lính cứu,lính gác,lính mới,lính ngự,lính thủy,lính tráng
lo âu,lo lắng,lo liệu,lo ngại,lo nghĩ,lo sợ,lo toan,lo xa
loa đài,loa kèn,loa kéo,loa phóng,loa thùng,loài người,loài vật
loạn lạc,loạn luân,loạn nhịp,loạn sắc,loạn thần,loạn thị,loạn trí
lòng bàn,lòng chảo,lòng dạ,lòng đỏ,lòng đất,lòng đường,lòng lợn,lòng người,lòng sông,lòng thành,lòng tin,lòng trắng
long bào,long cung,long đong,long lanh,long mạch,long môn,long nhãn,long phụng,long trọng,long vương
lối chơi,lối cũ,lối đi,lối mòn,lối nhỏ,lối ra,lối sống,lối thoát,lối vào
lỗi hẹn,lỗi lầm,lỗi mốt,lỗi nhịp,lỗi thời,lỗi tại
lớn khôn,lớn lao,lớn lên,lớn mạnh,lớn tiếng,lớn tuổi
lời ca,lời chào,lời chúc,lời giải,lời hay,lời hẹn,lời hứa,lời khuyên,lời nói,lời ru,lời thề,lời thoại,lời tựa,lời văn
lợi danh,lợi dụng,lợi hại,lợi ích,lợi lộc,lợi nhuận,lợi suất,lợi thế,lợi tiểu
lũ lụt,lũ quét,lũ trẻ,lũy kế,lũy thừa,lũy tre
lúa gạo,lúa mạch,lúa mì,lúa non,lúa nước,lúa nếp,lúa tẻ,lúa vàng
lụa là,luân chuyển,luân hồi,luân lý,luân lưu,luân phiên,luân thường
luận án,luận bàn,luận chiến,luận chứng,luận cứ,luận điểm,luận điệu,luận giải,luận ngữ,luận tội,luận văn
luật chơi,luật gia,luật học,luật lệ,luật pháp,luật sư,luật định
lục bình,lục địa,lục giác,lục lạc,lục lâm,lục lọi,lục quân,lục sắc,lục soát,lục thuỷ,lục tặc,lục tỉnh
lung lay,lung linh,lung tung,lùng bùng,lùng sục,lùng tìm
lửa cháy,lửa đạn,lửa hồng,lửa lòng,lửa tình,lửa trại
lựa chọn,lựa lời,lưng chừng,lưng đồi,lưng gù,lưng trời,lưng vốn
lược bỏ,lược đồ,lược ghi,lược khảo,lược sử,lược thuật,lược trình
lười biếng,lười nhác,lưới điện,lưới lửa,lưới tình,lưới trời
lương bổng,lương duyên,lương khô,lương tâm,lương thiện,lương thực,lương y
lượng giác,lượng hóa,lượng thứ,lượng từ,lượng tử
lướt sóng,lướt ván,lướt web,lưu ban,lưu bút,lưu chuyển,lưu danh,lưu diễn,lưu đày,lưu động,lưu giữ,lưu hành,lưu niệm,lưu ký,lưu lạc,lưu luyến,lưu lượng,lưu ly,lưu manh,lưu niên,lưu niệm,lưu thông,lưu trữ,lưu truyền,lưu vong,lưu ý
ly biệt,ly dị,ly hôn,ly hương,ly kỳ,ly nước,ly rượu,ly tán,ly trà
lý do,lý giải,lý hóa,lý lịch,lý luận,lý lẽ,lý lịch,lý sự,lý thuyết,lý tính,lý trí,lý tưởng
ma cà,ma chơi,ma cô,ma giáo,ma lực,ma mị,ma nữ,ma pháp,ma quái,ma quỷ,ma sát,ma thuật,ma trận,ma túy,ma vương
mã đề,mã hóa,mã lực,mã não,mã nguồn,mã số,mã thượng,mã vạch,mã đáo
mãi lực,mãi mãi,mãi võ,mai anh,mai cốt,mai danh,mai mối,mai mốt,mai phục,mai sau,mai táng,mai vàng
mái ấm,mái chèo,mái hiên,mái nhà,mái tóc,mái trường,mái vòm
màn ảnh,màn bạc,màn chào,màn đêm,màn hình,màn kịch,màn mưa,màn sương
mãn hạn,mãn kinh,mãn nguyện,mãn nhãn,mãn nhiệm,mãn phần,mãn tang,mãn tính
mang bầu,mang danh,mang ơn,mang tai,mang thai,mang theo,mang tiếng,mang vác
mạng lưới,mạng nhện,mạng sống,mạng xã,mạnh bạo,mạnh dạn,mạnh khỏe,mạnh mẽ,mạnh tay,mạnh thường
mảnh đất,mảnh đời,mảnh ghép,mảnh giấy,mảnh khảnh,mảnh mai,mảnh tình,mảnh trăng,mảnh vỡ
mạo danh,mạo hiểm,mạo muội,mạo nhận,mạo phạm
màu da,màu đỏ,màu hồng,màu mè,màu mỡ,màu sắc,màu trắng,màu vàng,màu xanh
máu chảy,máu lửa,máu me,máu mặt,máu mủ,máu nóng,máu lạnh,máu thịt,máu trắng
may áo,may mắn,may mặc,may mà,may rủi,may vá
máy ảnh,máy bay,máy bơm,máy cày,máy chiếu,máy chủ,máy giặt,máy hàn,máy hút,máy in,máy khoan,máy lạnh,máy lọc,máy móc,máy nổ,máy phát,máy quay,máy sấy,máy thở,máy tính,máy trộn,máy xay
mặc cả,mặc cảm,mặc định,mặc kệ,mặc niệm,mặc nhiên,mặc sức
mặn mà,mặn mòi,mặn nồng,mặn chát
mắt bão,mắt biếc,mắt cáo,mắt cá,mắt kính,mắt mèo,mắt nai,mắt phượng,mắt sáng,mắt thần,mắt xích
mặt bằng,mặt biển,mặt cắt,mặt dây,mặt đất,mặt hàng,mặt hoa,mặt kính,mặt mày,mặt mũi,mặt nạ,mặt nước,mặt phẳng,mặt phố,mặt sân,mặt tiền,mặt trận,mặt trăng,mặt trời
mây đen,mây hồng,mây khói,mây mù,mây mưa,mây núi,mây trắng,mây trời,mây xanh
mẹ cha,mẹ con,mẹ kế,mẹ nuôi,mẹ chồng,mẹ vợ,mẹ đẻ
mèo con,mèo hoang,mèo mướp,mèo rừng,mèo tam,mèo trắng,mèo đen
mềm dẻo,mềm mại,mềm mỏng,mềm nhũn,mềm yếu
mệnh đề,mệnh giá,mệnh hệ,mệnh lệnh,mệnh phụ,mệnh số
mệt lả,mệt lử,mệt mỏi,mệt nhoài,mệt xác
mì chính,mì gói,mì quảng,mì sợi,mì tôm,mì trộn,mì xào,mì ý
miền bắc,miền nam,miền núi,miền quê,miền tây,miền trung,miễn bàn,miễn dịch,miễn phí,miễn trừ,miễn tử
miệng ăn,miệng cười,miệng đời,miệng hố,miệng lưỡi,miệng núi,miệng tiếng
minh bạch,minh chứng,minh họa,minh quân,minh tinh,minh triết,minh oan,minh mẫn
mở cửa,mở đầu,mở đường,mở hàng,mở khóa,mở lòng,mở màn,mở mang,mở mắt,mở miệng,mở rộng,mở tiệc
mơ hồ,mơ màng,mơ mộng,mơ tưởng,mơ ước,mới cứng,mới đây,mới lạ,mới mẻ,mới tinh
mùa đông,mùa hạ,mùa hè,mùa hoa,mùa màng,mùa mưa,mùa nắng,mùa thu,mùa xuân
mưa bão,mưa bụi,mưa đá,mưa giông,mưa ngâu,mưa phùn,mưa rào,mưa xuân
mũi dao,mũi đất,mũi giáo,mũi kiếm,mũi kim,mũi nhọn,mũi tên,mũi tàu
mục đích,mục đồng,mục kích,mục lục,mục sư,mục tiêu,mục tử
mưu cầu,mưu đồ,mưu hại,mưu kế,mưu lược,mưu mẹo,mưu mô,mưu sát,mưu sinh,mưu sự,mưu toan,mưu trí
mỹ cảm,mỹ đức,mỹ học,mỹ lệ,mỹ mãn,mỹ miều,mỹ nam,mỹ nghệ,mỹ nhân,mỹ nữ,mỹ phẩm,mỹ quan,mỹ thuật,mỹ từ,mỹ vị
nam bộ,nam châm,nam cực,nam du,nam giới,nam nhi,nam nữ,nam sinh,nam tính,nam tử,nam vương
năng động,năng khiếu,năng lực,năng lượng,năng nổ,năng suất
nắng ấm,nắng chiều,nắng gắt,nắng gió,nắng hạ,nắng hồng,nắng mai,nắng mưa,nắng sớm,nắng vàng,nắng xuân
nâng cao,nâng cấp,nâng đỡ,nâng giá,nâng ly,nâng niu,nâng tầm
nét chữ,nét đẹp,nét mặt,nét vẽ,nét bút,nét duyên
nền đất,nền móng,nền nhà,nền nếp,nền tảng,nền văn
ngày càng,ngày đêm,ngày giờ,ngày hội,ngày lễ,ngày mai,ngày nay,ngày nghỉ,ngày qua,ngày sau,ngày sinh,ngày tết,ngày tháng,ngày thường,ngày trước,ngày xưa,ngày xuân
ngân hà,ngân hàng,ngân khố,ngân lượng,ngân nga,ngân phiếu,ngân quỹ,ngân sách,ngân vang
ngẫu hứng,ngẫu lực,ngẫu nhiên,ngẫu tượng
nghệ nhân,nghệ sĩ,nghệ thuật,nghề nghiệp,nghề phụ,nghề tay
nghi án,nghi binh,nghi thức,nghi kỵ,nghi lễ,nghi ngại,nghi ngờ,nghi phạm,nghi thức,nghi trượng,nghi vấn
nghĩa vụ,nghĩa bóng,nghĩa cử,nghĩa đen,nghĩa địa,nghĩa hiệp,nghĩa khí,nghĩa mẫu,nghĩa phụ,nghĩa quân,nghĩa sĩ,nghĩa tình,nghĩa trang
nghiêm chỉnh,nghiêm cẩn,nghiêm cấm,nghiêm khắc,nghiêm mật,nghiêm minh,nghiêm nghị,nghiêm ngặt,nghiêm phòng,nghiêm quân,nghiêm trang,nghiêm trọng,nghiêm túc
nghiên cứu,nghiền ngẫm,nghiến răng,nghiêng ngả,nghiêng nước
nghiệp chướng,nghiệp đoàn,nghiệp dư,nghiệp vụ,nghiệp báo
ngọc bích,ngọc bich,ngọc diện,ngọc hoàng,ngọc lan,ngọc ngà,ngọc nữ,ngọc phỉ,ngọc thạch,ngọc trai
ngọn cờ,ngọn đèn,ngọn gió,ngọn hải,ngọn lửa,ngọn nguồn,ngọn núi,ngọn sóng
ngọt bùi,ngọt lịm,ngọt ngào,ngọt sắc,ngọt xớt
ngôn luận,ngôn ngữ,ngôn từ,ngôn tình,ngôn hành
ngủ đông,ngủ gật,ngủ mê,ngủ mơ,ngủ ngon,ngủ nướng,ngủ quên,ngủ say,ngủ trưa
ngũ cốc,ngũ hành,ngũ linh,ngũ quả,ngũ sắc,ngũ vị
nguy biến,nguy cấp,nguy cơ,nguy hại,nguy hiểm,nguy khốn,nguy kịch,nguy nan,nguy nga
nguyên âm,nguyên bản,nguyên cáo,nguyên chất,nguyên cứu,nguyên do,nguyên đán,nguyên đơn,nguyên giá,nguyên khí,nguyên liệu,nguyên mẫu,nguyên nhân,nguyên tắc,nguyên thần,nguyên thủy,nguyên tiêu,nguyên tố,nguyên tử,nguyên vẹn
nguyệt cầu,nguyệt thực,nguyệt quế,nguyện cầu,nguyện ước,nguyện vọng
người bạn,người đẹp,người đời,người lớn,người mẫu,người nhà,người quen,người thân,người tình,người xưa,người yêu
nhà ăn,nhà băng,nhà báo,nhà bếp,nhà cái,nhà chùa,nhà cửa,nhà đất,nhà ga,nhà giáo,nhà hàng,nhà hát,nhà học,nhà khoa,nhà kính,nhà lá,nhà lầu,nhà máy,nhà nghỉ,nhà nước,nhà quê,nhà sách,nhà sàn,nhà sư,nhà tù,nhà tắm,nhà thờ,nhà thơ,nhà thuốc,nhà trẻ,nhà trường,nhà văn,nhà vệ,nhà vua,nhà xe,nhà xưởng
nhạc cụ,nhạc công,nhạc kịch,nhạc khúc,nhạc lý,nhạc nhẹ,nhạc phẩm,nhạc sĩ,nhạc trưởng,nhạc trẻ,nhạc vàng
nhân ái,nhân bản,nhân cách,nhân chứng,nhân công,nhân dân,nhân danh,nhân đạo,nhân đức,nhân duyên,nhân gian,nhân hậu,nhân hòa,nhân loại,nhân lực,nhân mãn,nhân mạng,nhân nghĩa,nhân phẩm,nhân quả,nhân quyền,nhân sâm,nhân sinh,nhân sự,nhân tài,nhân tâm,nhân tạo,nhân thân,nhân thế,nhân tính,nhân tình,nhân tố,nhân từ,nhân vật,nhân viên,nhân văn
nhận biết,nhận dạng,nhận diện,nhận định,nhận lời,nhận mặt,nhận nuôi,nhận thức,nhận tội,nhận xét
nhật bản,nhật báo,nhật ký,nhật lịch,nhật thực,nhật nguyệt
nhẹ nhàng,nhẹ nhõm,nhẹ tay,nhẹ tên,nhẹ dạ
nhiệt độ,nhiệt đới,nhiệt huyết,nhiệt kế,nhiệt lượng,nhiệt năng,nhiệt tâm,nhiệt thành,nhiệt tình
nhiệm kỳ,nhiệm màu,nhiệm sở,nhiệm vụ
nhịp cầu,nhịp đập,nhịp điệu,nhịp nhàng,nhịp sống,nhịp tim
nhỏ bé,nhỏ giọt,nhỏ mọn,nhỏ nhắn,nhỏ nhen,nhỏ nhẹ,nhỏ tuổi,nhỏ xíu
nhớ đời,nhớ mong,nhớ nhung,nhớ nhà,nhớ thương
nhu cầu,nhu đạo,nhu hòa,nhu mì,nhu nhược,nhu yếu
như ý,như thế,như vậy,nhựa đường,nhựa sống
niềm đam,niềm đau,niềm tin,niềm vui,niên đại,niên giám,niên hiệu,niên khóa,niên lịch,niên thiếu
nói chuyện,nói dối,nói đùa,nói khoác,nói lắp,nói láo,nói móc,nói nhỏ,nói phét,nói thật,nói tục,nói xấu
nóng bỏng,nóng bức,nóng giận,nóng hổi,nóng lòng,nóng nảy,nóng nực,nóng ruột,nóng sốt,nóng tính
nội bộ,nội các,nội chiến,nội chính,nội công,nội dung,nội địa,nội hàm,nội khoa,nội lực,nội ngoại,nội quy,nội tâm,nội thành,nội thất,nội thương,nội tiết,nội tình,nội trợ,nội trú,nội tuyến,nội vụ
nông dân,nông cụ,nông lâm,nông nghiệp,nông nổi,nông sản,nông thôn,nông trại,nông trường
nụ cười,nụ hoa,nụ hôn,nụ tầm,núi cao,núi đá,núi lửa,núi non,núi rừng,núi sông
nước ấm,nước bọt,nước cam,nước chấm,nước chè,nước cốt,nước đá,nước hoa,nước giải,nước ngọt,nước lọc,nước luộc,nước lèo,nước mắt,nước mắm,nước mía,nước mưa,nước nóng,nước ngoài,nước nhà,nước rửa,nước sông,nước sôi,nước suối,nước tương,nước uống
oan gia,oan hồn,oan khuất,oan nghiệt,oan ức,oan uổng
oanh liệt,oanh tạc,oanh vàng,ong bướm,ong chúa,ong mật,ong rừng,ong thợ,ong vò
ô cửa,ô dù,ô kính,ô nhiễm,ô tô,ô trống,ô vuông
ổ bánh,ổ cắm,ổ chuột,ổ cứng,ổ dịch,ổ khóa,ổ nhóm,ổ trứng
ôn bài,ôn dịch,ôn đới,ôn hòa,ôn luyện,ôn nhu,ôn tập,ôn tồn
ổn áp,ổn định,ổn thỏa,ông bà,ông cha,ông công,ông đồ,ông ngoại,ông nội,ông táo,ông trời
ống cống,ống dẫn,ống điếu,ống hút,ống kính,ống nghe,ống nghiệm,ống nhòm,ống nước,ống tiêm
ở ẩn,ở ghép,ở lại,ở nhà,ở trọ,ơn đức,ơn huệ,ơn nghĩa,ơn phước,ơn trời
phá án,phá cách,phá đám,phá giá,phá hủy,phá hoại,phá khóa,phá phách,phá sản,phá thai,phá vỡ
phản ánh,phản bác,phản bội,phản chiếu,phản công,phản cảm,phản diện,phản đối,phản động,phản hồi,phản kháng,phản khoa,phản lực,phản nghịch,phản ứng,phản pháo,phản tác,phản xạ
pháp chế,pháp danh,pháp đình,pháp định,pháp lý,pháp luật,pháp nhân,pháp quy,pháp sư,pháp thuật,pháp trường,pháp viện,pháp y
phát âm,phát ban,phát biểu,phát bóng,phát cuồng,phát đạt,phát điện,phát động,phát giác,phát hành,phát hiện,phát huy,phát minh,phát ngôn,phát nổ,phát quang,phát sinh,phát sóng,phát sốt,phát tài,phát tán,phát thanh,phát triển
phần cứng,phần lớn,phần mềm,phần mộ,phần thưởng,phần trăm,phần tử
phấn chấn,phấn đấu,phấn hoa,phấn khích,phấn khởi,phấn son
phép màu,phép lạ,phép tính,phép tắc,phép thuật,phép lịch
phi công,phi cơ,phi đạo,phi đạn,phi đội,phi thường,phi hành,phi lý,phi mã,phi nghĩa,phi pháp,phi tần,phi thương,phi tiêu,phi vụ
phiên âm,phiên bản,phiên chợ,phiên dịch,phiên tòa
phiền hà,phiền lòng,phiền muộn,phiền não,phiền phức,phiền toái
phim ảnh,phim bộ,phim hài,phim lẻ,phim nhựa,phim trường,phim truyện
phong ba,phong bao,phong bì,phong cảnh,phong cách,phong cầm,phong độ,phong hoa,phong kiến,phong lan,phong linh,phong lưu,phong nhã,phong phú,phong quang,phong sát,phong thái,phong thanh,phong thần,phong thủy,phong trần,phong trào,phong tục,phong ấn,phong tỏa
phòng ăn,phòng ban,phòng bị,phòng bệnh,phòng cháy,phòng chống,phòng dịch,phòng học,phòng hộ,phòng khách,phòng khám,phòng không,phòng mạch,phòng ngủ,phòng ngự,phòng ngừa,phòng ốc,phòng tắm,phòng thủ,phòng trà,phòng tránh,phòng trưng,phòng tuyến,phòng vệ
phố cổ,phố đi,phố đêm,phố hoa,phố phường,phố xá
phổ biến,phổ cập,phổ độ,phổ nhạc,phổ quang,phổ thông
phở bò,phở cuốn,phở gà,phở khô,phở tái,phở xào
phú cường,phú hộ,phú nông,phú ông,phú quý,phú thương,phú yên
phụ âm,phụ bạc,phụ bếp,phụ cấp,phụ đạo,phụ đề,phụ gia,phụ huynh,phụ kiện,phụ khoa,phụ lục,phụ nữ,phụ phí,phụ phẩm,phụ tá,phụ thuộc,phụ trách,phụ trợ,phụ tùng,phụ tử
phúc âm,phúc đáp,phúc đức,phúc hậu,phúc khảo,phúc lợi,phúc phận,phúc thẩm,phúc tinh,phúc tra
phục chế,phục chức,phục dịch,phục dựng,phục hồi,phục hưng,phục kích,phục linh,phục quốc,phục sinh,phục tùng,phục thiện,phục thù,phục trang,phục vụ
phương án,phương bắc,phương châm,phương diện,phương đông,phương hướng,phương nam,phương pháp,phương tây,phương thức,phương tiện,phương trình,phương trời,phương vị
quà cáp,quà tặng,quà vặt,quả báo,quả bóng,quả cảm,quả cầu,quả đất,quả đồi,quả ngọt,quả quyết,quả tang,quả thật,quả tim
quá bán,quá bước,quá cảnh,quá chén,quá cố,quá cỡ,quá đà,quá độ,quá hạn,quá khứ,quá khích,quá lời,quá mức,quá sức,quá tải,quá trình
quan âm,quan binh,quan chức,quan điểm,quan hệ,quan lại,quan liêu,quan lộ,quan niệm,quan phòng,quan sát,quan tài,quan tâm,quan tòa,quan trọng,quan trường
quản gia,quản giáo,quản hạt,quản lý,quản ngục,quản trị,quản thúc
quán ăn,quán bar,quán ăn,quán cơm,quán quân,quán triệt,quán tính,quán trọ,quán xá
quang cảnh,quang điện,quang học,quang hợp,quang minh,quang phổ,quang tuyến,quang vinh
quảng bá,quảng cáo,quảng đại,quảng trường,quảng trị
quân bài,quân bình,quân cảng,quân cờ,quân dân,quân dụng,quân đội,quân hàm,quân hiệu,quân khu,quân lực,quân luật,quân lệnh,quân nhân,quân pháp,quân phục,quân phiệt,quân sự,quân sư,quân số,quân trang,quân trường,quân tử,quân y
quần áo,quần chúng,quần đảo,quần đùi,quần jean,quần thể,quần tụ,quần vợt
quê cha,quê hương,quê mùa,quê nhà,quê quán
quy chuẩn,quy củ,quy định,quy hoạch,quy kết,quy luật,quy mô,quy nạp,quy phạm,quy quyển,quy tắc,quy trình,quy tụ,quy ước,quy đổi
quý bà,quý báu,quý giá,quý hiếm,quý hóa,quý khách,quý mến,quý ông,quý phái,quý tộc,quý trọng,quý vị
quyền anh,quyền bính,quyền cao,quyền hành,quyền lực,quyền lợi,quyền năng,quyền quý,quyền hạn,quyền thế,quyền uy
quyết chiến,quyết chí,quyết định,quyết đoán,quyết liệt,quyết tâm,quyết thắng,quyết toán,quyết tử
ra đi,ra đời,ra giá,ra hiệu,ra lệnh,ra mắt,ra mặt,ra quân,ra tay,ra trường,ra viện
rác rưởi,rải rác,rải thảm,ranh giới,ranh ma,ranh mãnh
rạng danh,rạng đông,rạng ngời,rạng rỡ,rạng sáng
răng cấm,răng cửa,răng hàm,răng khểnh,răng khôn,răng nanh,răng sữa
rắn chắc,rắn độc,rắn hổ,rắn lục,rắn rỏi,rắn săn
rất đỗi,rất mực,rất nhiều,rất tốt
rèn đúc,rèn giũa,rèn luyện,rèn sắt,reo hò,reo mừng,reo vang
rễ cây,rể quý,rời bỏ,rời đi,rời khỏi,rời rạc,rời xa
rơi lệ,rơi rớt,rơi rụng,rơi tự,rơi vãi
rộng lớn,rộng lượng,rộng mở,rộng rãi,rộng tay
ru ngủ,rủ rê,rủ lòng,rủi ro,rừng cây,rừng già,rừng núi,rừng rậm,rừng thông,rừng xanh
rượu cần,rượu chè,rượu đế,rượu mạnh,rượu mùi,rượu nếp,rượu nho,rượu thuốc,rượu vang,rượu trắng
sa bàn,sa mạc,sa ngã,sa sút,sa thải,sa trường,sa đọa
sách báo,sách giáo,sách lược,sách nhiễu,sách vở,sạch bóng,sạch sẽ,sạch trơn
sai bảo,sai biệt,sai khiến,sai lầm,sai lệch,sai phạm,sai sót,sai số,sai trái
sài gòn,sài lang,sấm chớp,sấm rền,sấm sét,sấm vang
sân bay,sân khấu,sân chơi,sân cỏ,sân ga,sân nhà,sân sau,sân thượng,sân trường,sân vận
sản lượng,sản nghiệp,sản phẩm,sản phụ,sản sinh,sản xuất,sản vật
sáng chói,sáng chế,sáng giá,sáng kiến,sáng lập,sáng lạng,sáng ngời,sáng rỡ,sáng sớm,sáng suốt,sáng tác,sáng tạo,sáng tỏ,sáng trưng
sao băng,sao biển,sao chép,sao chổi,sao hoa,sao kê,sao lưu,sao mai,sao sáng,sao trời,sao vàng
sắc bén,sắc đẹp,sắc điệu,sắc lệnh,sắc màu,sắc mặt,sắc nét,sắc phong,sắc sảo,sắc thái,sắc tố,sắc tộc
sắp đặt,sắp sửa,sắp xếp,sắt đá,sắt son,sắt thép
sâu bệnh,sâu bọ,sâu đậm,sâu kín,sâu lắng,sâu nặng,sâu rộng,sâu sắc,sâu thẳm,sâu xa
sầu bi,sầu đau,sầu đời,sầu muộn,sầu não,sầu riêng,sầu thương
sen đá,sen hồng,sen trắng,sét đánh,sĩ diện,sĩ khí,sĩ phu,sĩ quan,sĩ số,sĩ tử
siêu âm,siêu đẳng,siêu hạng,siêu hình,siêu mẫu,siêu nhân,siêu phẩm,siêu phàm,siêu sao,siêu thanh,siêu thị,siêu thực,siêu thoát,siêu tốc,siêu việt,siêu xe
sinh bình,sinh cảnh,sinh cơ,sinh công,sinh đôi,sinh động,sinh học,sinh hoạt,sinh kế,sinh khí,sinh khải,sinh linh,sinh lực,sinh lý,sinh mệnh,sinh nhật,sinh nở,sinh nhai,sinh phẩm,sinh ra,sinh sản,sinh sắc,sinh sống,sinh sôi,sinh sự,sinh thái,sinh thành,sinh thời,sinh tố,sinh tồn,sinh tử,sinh vật,sinh viên
số áo,số báo,số dư,số điện,số đỏ,số đông,số phận,số hóa,số học,số kiếp,số lẻ,số liệu,số lượng,số má,số mệnh,số nhiều,số phận,số thập,số tiền
sông băng,sông biển,sông cái,sông cầu,sông đà,sông hồng,sông hương,sông lam,sông ngòi,sông nước,sông núi,sông quê
sống chung,sống còn,sống động,sống lưng,sống mũi,sống sót,sống thử,sống ảo
sóng âm,sóng biển,sóng điện,sóng gió,sóng lừng,sóng ngầm,sóng thần,sóng sánh
sớm chiều,sớm hôm,sớm khuya,sớm mai,sớm muộn,sớm tối
sơn ca,sơn dương,sơn hà,sơn hào,sơn lâm,sơn mài,sơn nữ,sơn phết,sơn tặc,sơn thủy,sơn trà,sơn dầu
sư huynh,sư mẫu,sư muội,sư phụ,sư phạm,sư trưởng,sư tử,sư đoàn
sử dụng,sử gia,sử học,sử ký,sử liệu,sử sách,sử thi
sự cố,sự đời,sự nghiệp,sự kiện,sự thật,sự thể,sự tích,sự tình,sự việc,sự vật
sửa chữa,sửa đổi,sửa lỗi,sửa mình,sửa sang,sửa soạn,sửa sai
sức bật,sức bền,sức ép,sức gió,sức hút,sức khỏe,sức lực,sức mạnh,sức mua,sức nặng,sức nóng,sức sống,sức ép
sương gió,sương khói,sương mai,sương mù,sương muối,sương sa,sương sớm
tài ba,tài năng,tài cán,tài chính,tài danh,tài đức,tài giỏi,tài hoa,tài khoản,tài liệu,tài lộc,tài nghệ,tài nguyên,tài phiệt,tài phú,tài sản,tài sắc,tài trí,tài trợ,tài tử,tài vận,tài xế
tái bản,tái bút,tái chế,tái diễn,tái định,tái hiện,tái hợp,tái khám,tái lập,tái ngộ,tái phạm,tái phát,tái sinh,tái tạo,tái thiết
tam bảo,tam cấp,tam cô,tam đảo,tam giác,tam giới,tam hợp,tam quốc,tam tai,tam tài,tam tạng,tam thể,tam thức
tâm sự,tâm bệnh,tâm bình,tâm cảm,tâm huyết,tâm đắc,tâm điểm,tâm giao,tâm hồn,tâm khám,tâm linh,tâm lý,tâm niệm,tâm nguyện,tâm pháp,tâm phúc,tâm sinh,tâm thế,tâm thư,tâm tình,tâm tính,tâm trạng,tâm trí,tâm tư,tâm ý
tầm cao,tầm cỡ,tầm nhìn,tầm ngắm,tầm quan,tầm soát,tầm thường,tầm vóc,tầm xa
tân binh,tân cổ,tân cư,tân dược,tân gia,tân hôn,tân kỳ,tân lang,tân niên,tân nương,tân sinh,tân thời,tân tiến,tân trang,tân ước,tân văn,tân xuân
tận cùng,tận diệt,tận đáy,tận hưởng,tận lực,tận mắt,tận tâm,tận thế,tận tình,tận tụy,tận trung,tận tuyết,tận dụng
tập đoàn,tập gym,tập hợp,tập huấn,tập kết,tập kích,tập luyện,tập quán,tập sự,tập thể,tập trung,tập tành
tây bắc,tây du,tây nguyên,tây phương,tây tạng,tây y
tay áo,tay ba,tay bắt,tay chân,tay chơi,tay đua,tay lái,tay nghề,tay ngang,tay phải,tay sai,tay súng,tay trắng,tay trái,tay trong
tế bào,tế công,tế lễ,tế nhị,tế phẩm,tế tựu,tệ bạc,tệ hại,tệ nạn
tên gọi,tên hiệu,tên lửa,tên tuổi,tên riêng
tết đến,tết nhất,tết tây,tết ta,tết xuân
tha hương,tha lỗi,tha mạng,tha phương,tha thiết,tha thứ,tha tội
thái bình,thái cực,thái dương,thái độ,thái hậu,thái hòa,thái quá,thái sơn,thái sư,thái thú,thái thượng,thái tử
tham ăn,tham chiến,tham chiếu,tham dự,tham gia,tham khảo,tham lam,tham mưu,tham nhũng,tham ô,tham quan,tham vọng,tham vấn
thám hiểm,thám hoa,thám báo,thám tử
thân ái,thân cận,thân chinh,thân danh,thân hình,thân hữu,thân mật,thân nhân,thân phận,thân phụ,thân quyến,thân thiện,thân thiết,thân thể,thân thương,thân tín,thân tình,thân tộc,thân thuộc
thần bí,thần binh,thần chú,thần dân,thần diệu,thần dược,thần đồng,thần giao,thần hộ,thần hồn,thần khí,thần kinh,thần linh,thần lực,thần ma,thần nữ,thần pháp,thần sắc,thần sầu,thần thái,thần thánh,thần thoại,thần thông,thần tiên,thần tốc,thần tượng,thần y
thành bại,thành công,thành danh,thành đạt,thành địa,thành đô,thành hình,thành hôn,thành kiến,thành lập,thành lũy,thành ngữ,thành nhân,thành phần,thành phố,thành phẩm,thành quả,thành tâm,thành thật,thành thực,thành tích,thành trì,thành tựu,thành viên,thành ý
thanh âm,thanh bạch,thanh bình,thanh cao,thanh danh,thanh đạm,thanh địa,thanh điệu,thanh gươm,thanh khiết,thanh kiếm,thanh lịch,thanh lọc,thanh long,thanh lý,thanh mai,thanh minh,thanh nhạc,thanh niên,thanh nữ,thanh quản,thanh sắc,thanh tịnh,thanh tao,thanh thản,thanh thiếu,thanh toán,thanh tra,thanh trừng,thanh tú,thanh xuân
thảo cầm,thảo dược,thảo luận,thảo mộc,thảo nguyên,thảo phạt,thảo thơm,thảo trang
thấp bé,thấp cổ,thấp hèn,thấp thoáng,thấp thỏm
thất bại,thất bát,thất bảo,thất chí,thất đức,thất hẹn,thất học,thất kính,thất lạc,thất lễ,thất nghiệp,thất ngôn,thất sách,thất sắc,thất sơn,thất thần,thất thểu,thất thế,thất thủ,thất tín,thất tình,thất thoát,thất thường,thất truyền,thất vọng
thật lòng,thật ra,thật sự,thật tâm,thật thà,thật tình
thế chấp,thế cục,thế công,thế cờ,thế gian,thế giới,thế hệ,thế kỷ,thế lực,thế mạnh,thế năng,thế sự,thế thái,thế thân,thế trận,thế tục,thế vận,thế yếu
thể chất,thể diện,thể dục,thể hiện,thể lệ,thể loại,thể lực,thể nghiệm,thể thao,thể thức,thể tích,thể trạng,thể xác
thi công,thi cử,thi đấu,thi đua,thi hành,thi hài,thi hứng,thi nhân,thi pháp,thi phẩm,thi sĩ,thi thể,thi trượt,thi văn,thi viện
thị dân,thị giác,thị hiếu,thị lực,thị nữ,thị phạm,thị phi,thị sát,thị thực,thị trường,thị trấn,thị xã,thị uy
thích chí,thích hợp,thích nghi,thích thú,thích ứng
thiên ấn,thiên binh,thiên bẩm,thiên cơ,thiên cung,thiên đường,thiên đạo,thiên địa,thiên địch,thiên đình,thiên hà,thiên hạ,thiên hương,thiên kiêu,thiên kiến,thiên kim,thiên long,thiên lý,thiên mệnh,thiên nga,thiên nhiên,thiên niên,thiên phú,thiên quân,thiên sứ,thiên tai,thiên tài,thiên tạo,thiên thạch,thiên thần,thiên thanh,thiên thể,thiên thời,thiên thu,thiên thư,thiên tính,thiên tình,thiên triều,thiên trường,thiên tử,thiên văn,thiên vị,thiên vương
thiện ác,thiện cảm,thiện chí,thiện chiến,thiện duyên,thiện lương,thiện mỹ,thiện nghệ,thiện nguyện,thiện nhân,thiện tâm,thiện xạ,thiện ý
thiếu gia,thiếu máu,thiếu niên,thiếu nhi,thiếu nữ,thiếu sót,thiếu tá,thiếu thốn,thiếu tướng,thiếu úy
thịnh hành,thịnh nộ,thịnh soạn,thịnh suy,thịnh tình,thịnh trị,thịnh vượng
thời báo,thời biểu,thời buổi,thời cơ,thời cuộc,thời đại,thời điểm,thời gian,thời hạn,thời khắc,thời khóa,thời kỳ,thời lượng,thời sự,thời thế,thời tiết,thời trang,thời vận,thời vụ
thông báo,thông cảm,thông cống,thông dịch,thông điệp,thông hành,thông hiểu,thông lệ,thông minh,thông ngôn,thông qua,thông số,thông suốt,thông thái,thông thạo,thông thiên,thông thường,thông thương,thông tin,thông tri,thông tư,thông tuệ,thông dụng
thống chế,thống đốc,thống kê,thống khổ,thống lĩnh,thống nhất,thống soái,thống trị
thu âm,thu chi,thu dung,thu gom,thu hoạch,thu hồi,thu hút,thu nhập,thu ngân,thu phí,thu phục,thu thập,thu tiền,thu xếp
thủ đô,thủ đoạn,thủ khoa,thủ lĩnh,thủ môn,thủ phạm,thủ pháp,thủ quỹ,thủ tục,thủ thành,thủ thế,thủ thư,thủ tiêu,thủ trưởng,thủ tướng,thủ công
thú cưng,thú dữ,thú hoang,thú nhận,thú tính,thú tội,thú vị,thú vui,thú y
thuận buồm,thuận hòa,thuận lợi,thuận mắt,thuận miệng,thuận nghĩa,thuận tai,thuận thảo,thuận thiên,thuận tiện,thuận tình
thuốc bắc,thuốc cảm,thuốc độc,thuốc lá,thuốc men,thuốc nam,thuốc nổ,thuốc nhuộm,thuốc phiện,thuốc sâu,thuốc tây,thuốc thang
thủy binh,thủy chung,thủy cung,thủy chiến,thủy điện,thủy đậu,thủy lực,thủy ngân,thủy nguyên,thủy phần,thủy sản,thủy sinh,thủy tạ,thủy thủ,thủy tinh,thủy tổ,thủy triều,thủy vực
thư giãn,thư họa,thư ký,thư pháp,thư phòng,thư sinh,thư thái,thư từ,thư viện
thử thách,thử nghiệm,thử sức,thử tài,thử việc,thử lửa
thực chiến,thực chất,thực dân,thực dụng,thực đơn,thực địa,thực hành,thực hiện,thực khách,thực lực,thực nghiệm,thực phẩm,thực quyền,thực sự,thực tại,thực tập,thực tế,thực thể,thực thụ,thực tiễn,thực vật
thương binh,thương cảm,thương hiệu,thương gia,thương hại,thương hàn,thương khó,thương lái,thương lượng,thương mại,thương mến,thương nghiệp,thương nhớ,thương nhân,thương phẩm,thương tâm,thương thuyết,thương tích,thương tình,thương trường,thương vụ,thương xót,thương yêu
thưởng thức,thưởng ngoạn,thưởng phạt,thưởng trà
thượng đế,thượng đỉnh,thượng đẳng,thượng du,thượng lưu,thượng mã,thượng nguồn,thượng nghị,thượng sách,thượng sĩ,thượng tá,thượng tầng,thượng thừa,thượng tôn,thượng tướng,thượng úy,thượng viện
tiên cảnh,tiên đế,tiên đoán,tiên học,tiên khí,tiên lượng,tiên nữ,tiên ông,tiên phong,tiên quyết,tiên sinh,tiên sư,tiên thảo,tiên thiên,tiên tiến,tiên tri,tiên tử
tiền án,tiền bạc,tiền bối,tiền cảnh,tiền cọc,tiền công,tiền của,tiền đạo,tiền đề,tiền định,tiền đồn,tiền giả,tiền giấy,tiền gửi,tiền hậu,tiền kiếp,tiền lệ,tiền lương,tiền mặt,tiền mất,tiền mật,tiền nong,tiền phạt,tiền phòng,tiền phương,tiền sử,tiền tài,tiền tệ,tiền thân,tiền thưởng,tiền tiêu,tiền tuyến,tiền xu
tiến bộ,tiến công,tiến cử,tiến độ,tiến hóa,tiến hành,tiến quân,tiến sĩ,tiến tới,tiến trình,tiến triển
tiếng cười,tiếng động,tiếng gọi,tiếng hát,tiếng kêu,tiếng khóc,tiếng lòng,tiếng nói,tiếng sét,tiếng sóng,tiếng tăm,tiếng thở,tiếng vang,tiếng việt
tiếp cận,tiếp chiêu,tiếp chuyện,tiếp đón,tiếp giáp,tiếp khách,tiếp lực,tiếp nối,tiếp nhận,tiếp quản,tiếp sức,tiếp tay,tiếp tế,tiếp thị,tiếp thu,tiếp tục,tiếp ứng,tiếp viện,tiếp xúc
tiết chế,tiết diện,tiết độ,tiết hạnh,tiết kiệm,tiết khí,tiết lộ,tiết mục,tiết nghĩa,tiết tấu,tiết tháo,tiết trời
tiêu biểu,tiêu chuẩn,tiêu cực,tiêu đề,tiêu điểm,tiêu diệt,tiêu dùng,tiêu hao,tiêu hóa,tiêu khiển,tiêu pha,tiêu phòng,tiêu phí,tiêu sái,tiêu sản,tiêu tan,tiêu thụ,tiêu thức,tiêu tiền,tiêu tốn,tiêu trừ,tiêu xài
tiểu bang,tiểu biển,tiểu cầu,tiểu đội,tiểu đường,tiểu học,tiểu khu,tiểu luận,tiểu mạnh,tiểu mục,tiểu nhân,tiểu phẩm,tiểu sử,tiểu sư,tiểu tam,tiểu thuyết,tiểu thư,tiểu thương,tiểu tiết,tiểu tiện,tiểu tinh,tiểu tổ,tiểu trùng,tiểu tử,tiểu xảo
tìm hiểu,tìm kiếm,tìm tòi,tìm thấy,tìm ra
tin báo,tin buồn,tin cậy,tin đồn,tin dữ,tin học,tin mừng,tin nhắn,tin nóng,tin tức,tin tưởng,tin yêu
tín chấp,tín dụng,tín đồ,tín hiệu,tín ngưỡng,tín nhiệm,tín phiếu,tín tâm
tình ái,tình báo,tình bạn,tình ca,tình cảm,tình cảnh,tình cờ,tình đầu,tình địch,tình duyên,tình hình,tình huống,tình khúc,tình lang,tình lý,tình mẫu,tình nghĩa,tình nhân,tình nguyện,tình phí,tình phụ,tình quê,tình sử,tình sâu,tình thế,tình thơ,tình thương,tình tiết,tình trạng,tình trường,tình tự,tình yêu,tình ý
tinh anh,tinh binh,tinh cầu,tinh chất,tinh dầu,tinh giản,tinh hoa,tinh hoàn,tinh khôi,tinh khiết,tinh lực,tinh mộng,tinh nhuệ,tinh nghịch,tinh quái,tinh ranh,tinh sảo,tinh thần,tinh thể,tinh thông,tinh tế,tinh tú,tinh túy,tinh tường,tinh vân,tinh vi,tinh xảo
tính cách,tính chất,tính khí,tính mạng,tính năng,tính nết,tính tình,tính toán,tính từ,tính chất
tĩnh dưỡng,tĩnh điện,tĩnh lặng,tĩnh mạch,tĩnh mịch,tĩnh tâm,tĩnh tại,tĩnh vật
tò mò,tò vò,tỏ bày,tỏ lòng,tỏ tình,tỏ tường,tỏ ý
tòa án,tòa nhà,tòa soạn,tòa thánh,tòa tháp
toàn bộ,toàn cảnh,toàn cầu,toàn cục,toàn dân,toàn diện,toàn mỹ,toàn năng,toàn phần,toàn quân,toàn quyền,toàn quốc,toàn tập,toàn thắng,toàn thể,toàn thời,toàn trí,toàn vẹn
toán học,toán lý,toán pháp,toán tử
tóc dài,tóc đen,tóc giả,tóc mai,tóc mây,tóc ngắn,tóc sâu,tóc thề,tóc tiên,tóc trắng,tóc vàng,tóc xoăn
tối cao,tối cổ,tối đa,tối giản,tối hậu,tối kỵ,tối mật,tối nghĩa,tối om,tối ưu,tối tân,tối tăm,tối thiểu
tội ác,tội danh,tội đồ,tội lỗi,tội nghiệp,tội nhân,tội phạm,tội tình,tội trạng
tôn chỉ,tôn giáo,tôn kính,tôn nghiêm,tôn quý,tôn sư,tôn sùng,tôn thất,tôn thờ,tôn ti,tôn trọng,tôn vinh
tổ chức,tổ quốc,tổ tiên,tổ ấm,tổ chim,tổ hợp,tổ ong,tổ sư,tổ trưởng
tổng bí,tổng bộ,tổng công,tổng cục,tổng đài,tổng đốc,tổng giám,tổng hợp,tổng kết,tổng kho,tổng lực,tổng mục,tổng quát,tổng quản,tổng số,tổng thể,tổng thống,tổng tiến,tổng tư
tốt bụng,tốt đẹp,tốt gỗ,tốt lành,tốt mã,tốt nghiệp,tốt số,tốt tươi
trà chanh,trà đá,trà đạo,trà hoa,trà nóng,trà sen,trà sữa,trà thái,trà xanh
trả bài,trả đũa,trả giá,trả góp,trả lễ,trả lời,trả nợ,trả ơn,trả phép,trả thù,trả tiền
trai gái,trai tân,trai tráng,trai trẻ,trái bóng,trái cây,trái chiều,trái dấu,trái đất,trái mùa,trái ngang,trái ngược,trái phép,trái phiếu,trái tim
trạm dừng,trạm thu,trạm xá,trạm xăng,tràn đầy,tràn lan,tràn ngập,tràn trề
trạng nguyên,trạng sư,trạng thái,tranh ảnh,tranh biện,tranh chấp,tranh cãi,tranh cử,tranh đấu,tranh đua,tranh giành,tranh luận,tranh sơn,tranh tài,tranh thủ,tranh vẽ
trào dâng,trào lưu,trào phúng,trao đổi,trao giải,trao gửi,trao quyền,trao tay,trao thân
trắng bong,trắng muốt,trắng ngần,trắng phau,trắng tay,trắng tinh,trắng xóa
trăm năm,trăm phần,trăm sự,trăm tuổi,trăng hoa,trăng khuyết,trăng non,trăng rằm,trăng sáng,trăng sao,trăng thanh,trăng tròn
trẻ con,trẻ em,trẻ khỏe,trẻ măng,trẻ nhỏ,trẻ trung,trẻ thơ
trí dũng,trí khôn,trí lực,trí nhớ,trí óc,trí thức,trí trá,trí tuệ,trí tưởng
tri âm,tri ân,tri kỷ,tri giác,tri phủ,tri thức,triệt để,triệt hạ,triệt phá,triệt tiêu
triều cường,triều đại,triều đình,triều thần,triệu chứng,triệu hồi,triệu phú,triệu tập
trình bày,trình báo,trình diễn,trình diện,trình độ,trình duyệt,trình làng,trình tự
trò chơi,trò cười,trò chuyện,trò đùa,trò hề,trò vui
tròn đầy,tròn đều,tròn trịa,tròn trĩnh,tròn vai,tròn vuông,tròn xoe
trọng âm,trọng bệnh,trọng điểm,trọng dụng,trọng đại,trọng lượng,trọng lực,trọng nghĩa,trọng nhân,trọng tâm,trọng tài,trọng thưởng,trọng thương,trọng tình,trọng tội,trọng trách,trọng vọng,trọng yếu
trời cao,trời đất,trời đông,trời hạn,trời mưa,trời nắng,trời quang,trời sao,trời thu,trời xanh,trời xuân
trở ngại,trở thành,trở về,trở lại,trở mặt,trở mình
trợ cấp,trợ chiến,trợ giảng,trợ giúp,trợ giá,trợ lực,trợ lý,trợ niệm,trợ sinh,trợ tá,trợ tim,trợ uy
trung bình,trung bộ,trung cổ,trung dũng,trung du,trung đại,trung đoàn,trung gian,trung hậu,trung hiếu,trung hòa,trung học,trung kiên,trung lập,trung lưu,trung nghĩa,trung nguyên,trung niên,trung quân,trung quốc,trung sĩ,trung tá,trung tâm,trung thành,trung thực,trung thu,trung tuyến,trung tướng,trung úy,trung ương,trung vệ
trúng cử,trúng độc,trúng gió,trúng giải,trúng mùa,trúng số,trúng thầu,trúng thưởng,trúng tuyển
truyền bá,truyền cảm,truyền đạt,truyền điện,truyền hình,truyền khẩu,truyền kỳ,truyền lệnh,truyền máu,truyền nghề,truyền nhân,truyền nhiễm,truyền thông,truyền thống,truyền thuyết,truyền tin,truyền thuyết,truyền tải
truyện cổ,truyện cười,truyện dài,truyện kiếm,truyện ma,truyện ngắn,truyện tranh
trường ca,trường chinh,trường cửu,trường đua,trường học,trường hợp,trường kỳ,trường lớp,trường phái,trường quay,trường sa,trường sinh,trường sơn,trường thành,trường thọ,trường tồn
trưởng ban,trưởng lão,trưởng nam,trưởng nhóm,trưởng nữ,trưởng phòng,trưởng thành,trưởng thôn,trưởng tộc
tu bổ,tu chí,tu chính,tu đạo,tu dưỡng,tu hành,tu luyện,tu nghiệp,tu nhân,tu sĩ,tu sửa,tu tâm,tu thân,tu tiên,tu viện
tú cầu,tú tài,tủ áo,tủ bếp,tủ chè,tủ đồ,tủ kính,tủ lạnh,tủ sách,tủ thuốc
từ ái,từ biệt,từ bi,từ bỏ,từ chức,từ chối,từ điển,từ đường,từ hôn,từ khóa,từ loại,từ ngữ,từ thiện,từ thông,từ trường,từ vựng
tự ái,tự bạch,tự cao,tự chủ,tự cường,tự do,tự giác,tự hào,tự học,tự nhiên,tự hào,tự lập,tự lực,tự mãn,tự nguyện,tự nhiên,tự phát,tự quản,tự quyết,tự sát,tự sự,tự tại,tự tâm,tự tin,tự do,tự tôn,tự trị,tự trọng,tự truyện,tự hào,tự vệ,tự ý
tuần hoàn,tuần lễ,tuần lọc,tuần này,tuần sau,tuần tra,tuần trước,tuần trăng
tuổi đời,tuổi già,tuổi học,tuổi nhỏ,tuổi tác,tuổi thọ,tuổi thơ,tuổi trẻ,tuổi xuân
tuyệt bút,tuyệt chủng,tuyệt diệu,tuyệt đỉnh,tuyệt đối,tuyệt đẹp,tuyệt giao,tuyệt hảo,tuyệt kỹ,tuyệt mật,tuyệt mệnh,tuyệt mỹ,tuyệt phẩm,tuyệt sắc,tuyệt thực,tuyệt tình,tuyệt tích,tuyệt trần,tuyệt vời,tuyệt vọng
tư bản,tư cách,tư chất,tư duy,tư gia,tư hữu,tư liệu,tư lệnh,tư nhân,tư pháp,tư sản,tư sinh,tư tâm,tư thế,tư thù,tư tình,tư tưởng,tư vấn
tương ái,tương cận,tương đương,tương đồng,tương giao,tương hỗ,tương hợp,tương kế,tương khắc,tương lai,tương liên,tương ngộ,tương ớt,tương phản,tương phùng,tương quan,tương sinh,tương tác,tương thân,tương thích,tương trợ,tương truyền,tương tư,tương tự,tương ứng
tường minh,tường rào,tường tận,tường thành,tường thuật,tường trình,tường vôi
tưởng niệm,tưởng tượng,tưởng nhớ,tượng đài,tượng gỗ,tượng hình,tượng phật,tượng trưng
tươi cười,tươi đẹp,tươi mát,tươi mới,tươi ngon,tươi rói,tươi sáng,tươi sống,tươi tắn,tươi tỉnh,tươi trẻ
tuyệt vời,tuyên án,tuyên bố,tuyên chiến,tuyên dương,tuyên giáo,tuyên ngôn,tuyên thệ,tuyên truyền
tuyển chọn,tuyển cử,tuyển dụng,tuyển mộ,tuyển quân,tuyển sinh,tuyển tập,tuyển thủ
u ám,u buồn,u hoài,u mê,u minh,u nang,u sầu,u tối,u uất
ú ớ,ủ bệnh,ủ dột,ủ mưu,ủ men,ủ rũ,ủ rượu
ủy ban,ủy nhiệm,ủy quyền,ủy thác,ủy viên
uy danh,uy dũng,uy hiếp,uy lực,uy linh,uy nghiêm,uy nghi,uy phong,uy quyền,uy thế,uy tín,uy vũ
uống nước,uống rượu,uống thuốc,uống trà,ước ao,ước chừng,ước định,ước hẹn,ước lệ,ước lượng,ước mơ,ước mong,ước muốn,ước nguyện,ước số,ước tính,ước vọng
ưu ái,ưu điểm,ưu đãi,ưu đẳng,ưu đàm,ưu phiền,ưu sinh,ưu thế,ưu tiên,ưu tú,ưu tư,ưu việt
va chạm,va đập,va quệt,va vấp,và hơn
vả lại,vải bạt,vải bông,vải lụa,vải nhung,vải thiều,vải thô,vải vóc
vai diễn,vai phụ,vai trò,vai vế,vai chính
vài ba,vạn dặm,vạn đại,vạn hạnh,vạn kiếp,vạn lý,vạn năng,vạn niên,vạn sự,vạn thọ,vạn tuế,vạn vật,vạn xuân
vàng ánh,vàng bạc,vàng chanh,vàng cốm,vàng hoe,vàng khè,vàng mã,vàng mười,vàng óng,vàng ròng,vàng son,vàng tâm,vàng thau,vàng ươm
vang bóng,vang dội,vang lừng,vang rền,vang vọng
văn án,văn bằng,văn bản,văn cảnh,văn chương,văn công,văn đàn,văn hóa,văn học,văn kiện,văn miếu,văn minh,văn nghệ,văn ngôn,văn nhân,văn phạm,văn phòng,văn phong,văn phẩm,văn sĩ,văn tế,văn thân,văn thơ,văn thư,văn tự,văn vẻ,văn võ
vân du,vân gỗ,vân mẫu,vân tay,vân vê,vân vũ
vận chuyển,vận động,vận hạn,vận hành,vận hội,vận khí,vận lương,vận may,vận mệnh,vận số,vận tải,vận tốc
vấn an,vấn đáp,vấn đề,vấn nạn,vấn tâm,vấn tội,vấn vương
vật chất,vật chủ,vật dụng,vật giá,vật kính,vật liệu,vật lực,vật lý,vật nuôi,vật phẩm,vật thể,vật tư,vật vã
vẻ đẹp,vẻ mặt,vẻ ngoài,vẻ vang,vé máy,vé mời,vé số,vé tàu,vé xe
vệ binh,vệ đường,vệ quốc,vệ sinh,vệ sĩ,vệ tinh
về đích,về hưu,về nguồn,về nhà,về quê,về sau,về vườn
vết bầm,vết cắt,vết chân,vết chém,vết nhơ,vết nứt,vết rách,vết sẹo,vết thương,vết tích,vết xước
vi ảnh,vi ba,vi bước,vi chất,vi diệu,vi hành,vi khuẩn,vi lượng,vi mô,vi nấm,vi phạm,vi rút,vi sinh,vi thể,vi tính,vi trùng,viễn cảnh,viễn chinh,viễn cổ,viễn dương,viễn đông,viễn du,viễn thông,viễn thị,viễn tưởng,viễn vọng
vị cay,vị đắng,vị giác,vị hôn,vị mặn,vị ngọt,vị nhân,vị thành,vị thế,vị trí,vị thuốc
việc công,việc làm,việc nhà,việc nước,việc riêng,việc thiện
viên bi,viên chức,viên đạn,viên đá,viên mãn,viên ngọc,viên phấn,viên quan,viên thuốc
viện bảo,viện binh,viện dẫn,viện phí,viện trưởng,viện trợ
viết lách,viết tắt,viết tay,viết thư,viết văn
việt kiều,việt nam,việt ngữ,việt sử,việt vị
vinh dự,vinh danh,vinh hiển,vinh hoa,vinh quang,vinh quy,vinh thân
vĩnh biệt,vĩnh cửu,vĩnh hằng,vĩnh viễn,vĩnh phúc
vô biên,vô cảm,vô căn,vô cùng,vô cực,vô danh,vô đạo,vô điều,vô định,vô độ,vô duyên,vô giá,vô hạn,vô hại,vô hình,vô hiệu,vô học,vô ích,vô kể,vô lễ,vô lý,vô lượng,vô minh,vô nghĩa,vô nhân,vô ơn,vô phép,vô sản,vô số,vô song,vô sự,vô tâm,vô tận,vô thần,vô thức,vô thưởng,vô tình,vô tội,vô trí,vô trung,vô tư,vô tuyến,vô vị,vô vọng
võ công,võ đài,võ đạo,võ đường,võ hiệp,võ lâm,võ nghệ,võ sĩ,võ sư,võ thuật,võ trang
vòng bi,vòng cung,vòng đời,vòng hoa,vòng kim,vòng loại,vòng quanh,vòng tay,vòng tròn,vòng vây,vòng vo,vòng xoay
vợ chồng,vợ con,vợ hiền,vợ lẽ,vợ nhỏ,vợ sắp
vũ bão,vũ công,vũ đạo,vũ đài,vũ điệu,vũ khí,vũ khúc,vũ lực,vũ nữ,vũ sư,vũ trang,vũ trường,vũ trụ
vụ án,vụ chiêm,vụ đông,vụ hè,vụ lợi,vụ mùa,vụ nổ,vụ việc
vua chúa,vua hài,vua phá,vua trò,vui buồn,vui chơi,vui lòng,vui mắt,vui mừng,vui nhộn,vui tai,vui tính,vui tươi,vui vẻ
vùng biển,vùng cao,vùng đất,vùng đệm,vùng kín,vùng núi,vùng quê,vùng sâu,vùng trời,vùng ven,vùng xanh
vườn bách,vườn cây,vườn hoa,vườn ươm,vườn rau,vườn thú,vườn trẻ
vượt bậc,vượt biên,vượt cạn,vượt cấp,vượt khó,vượt lên,vượt mức,vượt ngục,vượt qua,vượt rào,vượt sóng,vượt trội
vương bá,vương giả,vương hầu,vương miện,vương phi,vương phủ,vương quốc,vương quyền,vương thất,vương tôn,vương triều,vương vấn
xa cách,xa hoa,xa lánh,xa lạ,xa lộ,xa mờ,xa ngái,xa rời,xa tít,xa vời,xa xăm,xa xỉ,xa xôi,xa xưa
xã giao,xã hội,xã luận,xã tắc,xã trưởng,xã viên
xác chết,xác định,xác lập,xác minh,xác nhận,xác thực,xác suất,xác tín,xác ướp,xác xơ
xám ngoét,xám xịt,xanh biếc,xanh đậm,xanh đen,xanh dương,xanh lá,xanh lè,xanh lơ,xanh mượt,xanh ngắt,xanh ngọc,xanh nhạt,xanh non,xanh rì,xanh rờn,xanh thẳm,xanh tươi,xanh um,xanh xao
xào nấu,xào xáo,xảo ngôn,xảo quyệt,xảo trá,xảo thuật
xây dựng,xây đắp,xây nhà,xây tổ,xây xát
xe buýt,xe cứu,xe cộ,xe đạp,xe điện,xe đua,xe hơi,xe khách,xe kéo,xe lăn,xe lửa,xe máy,xe ngựa,xe ôm,xe tăng,xe tải,xe đẩy
xem bói,xem chừng,xem mắt,xem nhẹ,xem phim,xem ra,xem thường,xem xét
xếp đặt,xếp hàng,xếp hạng,xếp hình,xếp loại,xếp lớp,xếp xó
xin ăn,xin chào,xin lỗi,xin phép,xin tha,xin thề,xin việc
xinh đẹp,xinh tươi,xinh xắn,xinh xẻo
xó bếp,xó nhà,xó xỉnh,xóa bỏ,xóa đói,xóa mờ,xóa nhòa,xóa sổ,xóa tan,xóa trắng
xóm giềng,xóm làng,xóm nhỏ,xóm trọ,xong xuôi,xót xa,xót thương
xu hướng,xu thế,xu thời,xu nịnh,xuất bản,xuất binh,xuất cảnh,xuất chinh,xuất chúng,xuất công,xuất dương,xuất đầu,xuất gia,xuất giá,xuất hành,xuất hiện,xuất huyết,xuất khẩu,xuất ngũ,xuất nhập,xuất phát,xuất quân,xuất sắc,xuất sư,xuất thân,xuất thần,xuất tinh,xuất trình,xuất viện,xuất xưởng
xuân sắc,xuân xanh,xuân phân,xuân hòa,xuân thì,xuân thu,xuân tình
xuống cấp,xuống dốc,xuống đường,xuống giá,xuống hàng,xuống lệnh,xuống núi,xuống sức,xuống tay,xuống tóc,xuống xe
xương chậu,xương cốt,xương đòn,xương đùi,xương khớp,xương máu,xương rồng,xương sống,xương sườn,xương thịt
xứ đạo,xứ lạ,xứ người,xứ sở,xứ thanh,xử án,xử bắn,xử lý,xử phạt,xử sự,xử thế,xử trí,xử tử
y án,y bác,y dược,y học,y khoa,y lệnh,y lý,y pháp,y phục,y sĩ,y tá,y tế,y thuật,y viện
ý chí,ý định,ý đồ,ý kiến,ý nghĩa,ý niệm,ý nguyện,ý thức,ý tưởng,ý trung,ý muốn
yên ắng,yên bình,yên giấc,yên hàn,yên lành,yên lòng,yên ngựa,yên nghỉ,yên ổn,yên phận,yên tâm,yên thân,yên tĩnh,yên vị,yên vui
yến tiệc,yến sào,yến mạch,yểm bùa,yểm hộ,yểm trợ
yêu cầu,yêu chuộng,yêu dấu,yêu đương,yêu kiều,yêu ma,yêu mến,yêu nghề,yêu nghiệt,yêu nữ,yêu quý,yêu quái,yêu sách,yêu tinh,yêu thương,yêu thích,yêu vụng,yêu đời
yếu bóng,yếu điểm,yếu đuối,yếu hèn,yếu kém,yếu lược,yếu mệnh,yếu mềm,yếu ớt,yếu sinh,yếu thế,yếu tố,yếu ớt
`;

// Build normalized set and first-syllable index map for O(1) lookup & chain matching.
const wordSet = new Set();
const byFirst = new Map();

for (const raw of RAW_NOITU_WORDS.split(/[,\n]+/)) {
  const w = raw.trim().toLowerCase().replace(/\s+/g, " ");
  const parts = w.split(" ");
  if (parts.length !== 2) continue;
  if (wordSet.has(w)) continue;
  wordSet.add(w);
  const first = parts[0];
  if (!byFirst.has(first)) byFirst.set(first, []);
  byFirst.get(first).push(w);
}

export const NOITU_SET = wordSet;
export const NOITU_BY_FIRST = byFirst;
export const NOITU_LIST = [...wordSet];

/** Returns starter words that have at least 3 valid follow-up words so games last long. */
export const NOITU_STARTERS = NOITU_LIST.filter((w) => {
  const tail = w.split(" ")[1];
  return (byFirst.get(tail)?.length || 0) >= 3;
});

// ===================== ĐOÁN TỪ (HANGMAN) =====================
export const DOANTU_BANK = [
  { word: "vietnam", display: "Việt Nam", hint: "Đất nước hình chữ S" },
  { word: "trungthu", display: "Trung Thu", hint: "Tết rước đèn ông sao, ăn bánh nướng" },
  { word: "trasua", display: "Trà Sữa", hint: "Đồ uống quốc dân có trân châu" },
  { word: "laptrinh", display: "Lập Trình", hint: "Viết code tạo phần mềm, bot" },
  { word: "dienthoai", display: "Điện Thoại", hint: "Thiết bị liên lạc bỏ túi" },
  { word: "phobo", display: "Phở Bò", hint: "Món nước truyền thống nổi tiếng Hà Nội" },
  { word: "bongda", display: "Bóng Đá", hint: "Môn thể thao vua" },
  { word: "hoahong", display: "Hoa Hồng", hint: "Loài hoa biểu tượng của tình yêu" },
  { word: "maytinh", display: "Máy Tính", hint: "Thiết bị có bàn phím và màn hình" },
  { word: "dulich", display: "Du Lịch", hint: "Đi khám phá nhiều vùng đất mới" },
  { word: "amnhac", display: "Âm Nhạc", hint: "Giai điệu giúp thư giãn tâm hồn" },
  { word: "mattrang", display: "Mặt Trăng", hint: "Vệ tinh tự nhiên của Trái Đất" },
  { word: "banhchung", display: "Bánh Chưng", hint: "Bánh hình vuông ngày Tết cổ truyền" },
  { word: "aodai", display: "Áo Dài", hint: "Trang phục truyền thống Việt Nam" },
  { word: "cauvong", display: "Cầu Vồng", hint: "Hiện tượng 7 sắc xuất hiện sau mưa" },
  { word: "saobang", display: "Sao Băng", hint: "Vệt sáng vụt qua bầu trời đêm để ước nguyện" },
  { word: "huongduong", display: "Hướng Dương", hint: "Loài hoa luôn hướng về Mặt Trời" },
  { word: "nganhang", display: "Ngân Hàng", hint: "Nơi gửi tiền và giao dịch tài chính" },
  { word: "sieunhan", display: "Siêu Nhân", hint: "Anh hùng giải cứu thế giới" },
  { word: "dongho", display: "Đồng Hồ", hint: "Vật dụng dùng để xem giờ" },
  { word: "saurieng", display: "Sầu Riêng", hint: "Vua của các loại trái cây miền Nam" },
  { word: "banhmi", display: "Bánh Mì", hint: "Món ăn đường phố Việt nổi tiếng thế giới" },
  { word: "hoasen", display: "Hoa Sen", hint: "Gần bùn mà chẳng hôi tanh mùi bùn" },
  { word: "vutru", display: "Vũ Trụ", hint: "Không gian bao la chứa hàng tỷ thiên hà" },
  { word: "kimcuong", display: "Kim Cương", hint: "Loại đá quý cứng nhất hành tinh" },
  { word: "haisan", display: "Hải Sản", hint: "Tôm, cua, cá, mực từ biển cả" },
  { word: "xemay", display: "Xe Máy", hint: "Phương tiện 2 bánh phổ biến nhất VN" },
  { word: "caphe", display: "Cà Phê", hint: "Thức uống giúp tỉnh táo buổi sáng" },
  { word: "matkhau", display: "Mật Khẩu", hint: "Dãy ký tự bảo vệ tài khoản" },
  { word: "thoitiet", display: "Thời Tiết", hint: "Nắng, mưa, gió, bão hằng ngày" },
  { word: "lichsu", display: "Lịch Sử", hint: "Môn học kể về các triều đại xưa" },
  { word: "hoanghon", display: "Hoàng Hôn", hint: "Khoảnh khắc Mặt Trời lặn buổi chiều" },
  { word: "binhminh", display: "Bình Minh", hint: "Ánh sáng đầu tiên của buổi sáng" },
  { word: "thuviện".replace("ệ", "e"), display: "Thư Viện", hint: "Nơi lưu giữ rất nhiều sách để đọc" },
  { word: "congvien", display: "Công Viên", hint: "Không gian xanh để đi dạo, tập thể dục" },
  { word: "benhvien", display: "Bệnh Viện", hint: "Nơi bác sĩ khám và chữa bệnh" },
];

// ===================== VUA TIẾNG VIỆT =====================
export const VUA_TIENG_VIET_BANK = [
  "có công mài sắt có ngày nên kim",
  "uống nước nhớ nguồn",
  "ăn quả nhớ kẻ trồng cây",
  "gần mực thì đen gần đèn thì rạng",
  "một cây làm chẳng nên non",
  "đi một ngày đàng học một sàng khôn",
  "lá lành đùm lá rách",
  "tốt gỗ hơn tốt nước sơn",
  "thất bại là mẹ thành công",
  "học ăn học nói học gói học mở",
  "đoàn kết là sức mạnh",
  "không thầy đố mày làm nên",
  "nhất tự vi sư bán tự vi sư",
  "tiên học lễ hậu học văn",
  "anh em như thể tay chân",
  "máu chảy ruột mềm",
  "giấy rách phải giữ lấy lề",
  "đói cho sạch rách cho thơm",
  "thương người như thể thương thân",
  "cái nết đánh chết cái đẹp",
  "lời nói chẳng mất tiền mua",
  "có thực mới vực được đạo",
  "nước chảy đá mòn",
  "kiến tha lâu cũng đầy tổ",
  "lửa thử vàng gian nan thử sức",
  "chớ thấy sóng cả mà ngã tay chèo",
  "tích tiểu thành đại",
  "bán anh em xa mua láng giềng gần",
  "một giọt máu đào hơn ao nước lã",
  "nhập gia tùy tục",
  "đêm tháng năm chưa nằm đã sáng",
  "ngày tháng mười chưa cười đã tối",
  "thuận vợ thuận chồng tát biển đông cũng cạn",
  "cá không ăn muối cá ươn",
  "học đi đôi với hành",
  "biết người biết ta trăm trận trăm thắng",
  "một điều nhịn chín điều lành",
  "ở hiền gặp lành",
  "gieo gió gặt bão",
  "sai một ly đi một dặm",
];

// ===================== ĐUỔI HÌNH BẮT CHỮ =====================
export const DHBC_BANK = [
  { clue: "🐝 + 🍯", answer: "mật ong", hint: "Chất ngọt do ong tạo ra" },
  { clue: "🌊 + 🐎", answer: "hải mã", hint: "Loài cá biển có đầu giống ngựa" },
  { clue: "🔥 + 🐉", answer: "hỏa long", hint: "Rồng lửa" },
  { clue: "🌧️ + 🌈", answer: "cầu vồng", hint: "7 sắc sau cơn mưa" },
  { clue: "🍎 + 📱", answer: "iphone", hint: "Điện thoại của Apple" },
  { clue: "☀️ + 🌻", answer: "hướng dương", hint: "Loài hoa màu vàng" },
  { clue: "❄️ + 🏔️", answer: "băng sơn", hint: "Núi băng" },
  { clue: "🐔 + 🥚", answer: "trứng gà", hint: "Món ăn quen thuộc buổi sáng" },
  { clue: "💎 + ❤️", answer: "kim cương", hint: "Đá quý đắt giá" },
  { clue: "⚡ + 🦸", answer: "siêu nhân", hint: "Nhân vật có siêu năng lực" },
  { clue: "🌙 + 🥮", answer: "bánh trung thu", hint: "Món bánh rằm tháng 8" },
  { clue: "🐟 + 🦈", answer: "cá mập", hint: "Sát thủ đại dương" },
  { clue: "🏠 + 🏫", answer: "nhà trường", hint: "Nơi học sinh đến học" },
  { clue: "👁️ + 🐱", answer: "mắt mèo", hint: "Đôi mắt rất tinh trong bóng tối" },
  { clue: "🌳 + 🌉", answer: "cây cầu", hint: "Công trình bắc qua sông" },
  { clue: "🦁 + 👑", answer: "vua sư tử", hint: "Bộ phim hoạt hình nổi tiếng Disney" },
  { clue: "🌊 + 🌪️", answer: "sóng thần", hint: "Thiên tai lớn từ đại dương" },
  { clue: "⭐ + ☄️", answer: "sao băng", hint: "Vệt sáng trên bầu trời đêm" },
  { clue: "🌶️ + 🧂", answer: "muối ớt", hint: "Gia vị chấm trái cây" },
  { clue: "🥛 + 🍵", answer: "trà sữa", hint: "Đồ uống giới trẻ cực mê" },
  { clue: "💵 + 🏦", answer: "ngân hàng", hint: "Nơi giao dịch tiền tệ" },
  { clue: "🎵 + 🎤", answer: "ca sĩ", hint: "Người hát trên sân khấu" },
  { clue: "👻 + 🐺", answer: "ma sói", hint: "Trò chơi board game nổi tiếng" },
  { clue: "🌧️ + 🪨", answer: "mưa đá", hint: "Cơn mưa rơi ra cục băng" },
  { clue: "🧠 + ⚡", answer: "động não", hint: "Suy nghĩ thật kỹ" },
  { clue: "🔥 + 🏔️", answer: "núi lửa", hint: "Ngọn núi phun trào dung nham" },
  { clue: "🐉 + 🐦", answer: "long phụng", hint: "Rồng và phượng sum vầy" },
  { clue: "🍉 + 🧊", answer: "dưa hấu đá", hint: "Món giải khát mùa hè" },
  { clue: "📖 + 🗺️", answer: "bản đồ", hint: "Công cụ chỉ đường" },
  { clue: "🐴 + 🦓", answer: "ngựa vằn", hint: "Loài ngựa có sọc đen trắng" },
  { clue: "🦋 + 🌸", answer: "hoa bướm", hint: "Cảnh đẹp mùa xuân" },
  { clue: "⏰ + 💣", answer: "bom hẹn giờ", hint: "Vật nổ đếm ngược" },
  { clue: "👓 + ☀️", answer: "kính râm", hint: "Đeo khi đi trời nắng" },
  { clue: "🚂 + 🔥", answer: "tàu hỏa", hint: "Phương tiện chạy trên đường ray" },
  { clue: "⚽ + 🏆", answer: "cúp bóng đá", hint: "Giải thưởng môn thể thao vua" },
  { clue: "🐼 + 🎋", answer: "gấu trúc", hint: "Loài vật thích ăn tre trúc" },
];

// ===================== AI LÀ TRIỆU PHÚ (35+ CÂU HỎI) =====================
export const ALTP_BANK = [
  { q: "Thủ đô của Việt Nam là thành phố nào?", opts: ["A. TP.HCM", "B. Hà Nội", "C. Đà Nẵng", "D. Huế"], a: "b" },
  { q: "Hành tinh nào gần Mặt Trời nhất?", opts: ["A. Sao Thủy", "B. Sao Kim", "C. Trái Đất", "D. Sao Hỏa"], a: "a" },
  { q: "Công thức hóa học của nước là gì?", opts: ["A. CO2", "B. O2", "C. H2O", "D. NaCl"], a: "c" },
  { q: "Đỉnh núi cao nhất Việt Nam là?", opts: ["A. Bà Đen", "B. Langbiang", "C. Fansipan", "D. Bạch Mã"], a: "c" },
  { q: "Ai là tác giả Truyện Kiều?", opts: ["A. Nguyễn Trãi", "B. Nguyễn Du", "C. Hồ Xuân Hương", "D. Nguyễn Khuyến"], a: "b" },
  { q: "Đơn vị đo cường độ dòng điện là?", opts: ["A. Vôn", "B. Ôm", "C. Oát", "D. Ampe"], a: "d" },
  { q: "Châu lục nào lớn nhất thế giới?", opts: ["A. Châu Phi", "B. Châu Mỹ", "C. Châu Á", "D. Châu Âu"], a: "c" },
  { q: "Năm 1975 gắn với sự kiện lịch sử nào của Việt Nam?", opts: ["A. Điện Biên Phủ", "B. Giải phóng miền Nam", "C. Cách mạng Tháng 8", "D. Đổi Mới"], a: "b" },
  { q: "Ngôn ngữ lập trình nào chạy trực tiếp trong trình duyệt web?", opts: ["A. JavaScript", "B. C", "C. Fortran", "D. Pascal"], a: "a" },
  { q: "Một năm nhuận có bao nhiêu ngày?", opts: ["A. 364", "B. 365", "C. 366", "D. 367"], a: "c" },
  { q: "Sông nào dài nhất thế giới?", opts: ["A. Sông Hồng", "B. Sông Mê Kông", "C. Sông Nile", "D. Sông Hoàng Hà"], a: "c" },
  { q: "Kim loại nào ở thể lỏng ở nhiệt độ phòng?", opts: ["A. Sắt", "B. Thủy ngân", "C. Nhôm", "D. Đồng"], a: "b" },
  { q: "Quốc gia nào có diện tích lớn nhất thế giới?", opts: ["A. Mỹ", "B. Trung Quốc", "C. Nga", "D. Canada"], a: "c" },
  { q: "Bác Hồ đọc Tuyên ngôn Độc lập vào ngày tháng năm nào?", opts: ["A. 19/08/1945", "B. 02/09/1945", "C. 30/04/1975", "D. 07/05/1954"], a: "b" },
  { q: "Con vật nào là biểu tượng của đất nước Úc?", opts: ["A. Gấu trúc", "B. Kangaroo", "C. Voi trắng", "D. Đại bàng"], a: "b" },
  { q: "Vitamin nào giúp tăng cường thị lực cho mắt?", opts: ["A. Vitamin A", "B. Vitamin D", "C. Vitamin K", "D. Vitamin B12"], a: "a" },
  { q: "Đại dương nào lớn nhất hành tinh?", opts: ["A. Đại Tây Dương", "B. Ấn Độ Dương", "C. Thái Bình Dương", "D. Bắc Băng Dương"], a: "c" },
  { q: "Ai là người phát minh ra bóng đèn sợi đốt thương mại đầu tiên?", opts: ["A. Albert Einstein", "B. Thomas Edison", "C. Isaac Newton", "D. Nikola Tesla"], a: "b" },
  { q: "Đơn vị tiền tệ của Nhật Bản là gì?", opts: ["A. Won", "B. Nhân dân tệ", "C. Yên", "D. Baht"], a: "c" },
  { q: "Vịnh Hạ Long thuộc tỉnh nào của Việt Nam?", opts: ["A. Hải Phòng", "B. Quảng Ninh", "C. Thanh Hóa", "D. Nghệ An"], a: "b" },
  { q: "Nhiệt độ sôi của nước ở áp suất chuẩn là bao nhiêu độ C?", opts: ["A. 90°C", "B. 95°C", "C. 100°C", "D. 120°C"], a: "c" },
  { q: "Số Pi (π) xấp xỉ bằng bao nhiêu?", opts: ["A. 3.14", "B. 2.71", "C. 1.61", "D. 3.41"], a: "a" },
  { q: "Cơ quan nào trong cơ thể người bơm máu đi nuôi cơ thể?", opts: ["A. Phổi", "B. Gan", "C. Tim", "D. Thận"], a: "c" },
  { q: "Tác phẩm 'Dế Mèn phiêu lưu ký' là của nhà văn nào?", opts: ["A. Nam Cao", "B. Tô Hoài", "C. Ngô Tất Tố", "D. Vũ Trọng Phụng"], a: "b" },
  { q: "Tháp Eiffel nằm ở thành phố nào?", opts: ["A. London", "B. Rome", "C. Paris", "D. Berlin"], a: "c" },
  { q: "Trong bảng tuần hoàn, ký hiệu 'Au' là nguyên tố nào?", opts: ["A. Bạc", "B. Vàng", "C. Đồng", "D. Nhôm"], a: "b" },
  { q: "Môn cờ vua có tổng cộng bao nhiêu ô trên bàn cờ?", opts: ["A. 36", "B. 49", "C. 64", "D. 81"], a: "c" },
  { q: "Đội tuyển bóng đá nào vô địch World Cup 2022?", opts: ["A. Pháp", "B. Brazil", "C. Argentina", "D. Đức"], a: "c" },
  { q: "Loài chim nào có thể bay lùi?", opts: ["A. Chim ưng", "B. Chim ruồi", "C. Chim sẻ", "D. Chim bồ câu"], a: "b" },
  { q: "Thành phố nào của Việt Nam được mệnh danh là 'Thành phố ngàn hoa'?", opts: ["A. Nha Trang", "B. Đà Lạt", "C. Sa Pa", "D. Phú Quốc"], a: "b" },
];
