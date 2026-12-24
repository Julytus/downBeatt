# Chạy từ thư mục backend: bash ../tools/benchmark/tao_csdl_do.sh <tên CSDL mới> <số LUT>
# Chép downBeat sang CSDL đo rồi nhân bản LUT đã xuất bản tới đủ số LUT (N > 36). Đo xong thì DROP DATABASE.
PW=$(grep '^MYSQL_ROOT_PASSWORD=' .env | cut -d= -f2- | tr -d '\r"')
docker exec -e MYSQL_PWD="$PW" downBeat-mysql sh -c "mysql -uroot -e 'CREATE DATABASE $1' && mysqldump -uroot --single-transaction --no-tablespaces downBeat | mysql -uroot $1"
docker exec -i -e MYSQL_PWD="$PW" downBeat-mysql mysql -uroot $1 <<SQL
SET @base=(SELECT MAX(id) FROM lut), @p=(SELECT COUNT(*) FROM lut WHERE status='PUBLISHED');
SET SESSION cte_max_recursion_depth=5000;
CREATE TABLE _m AS WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM s WHERE i<$2-36),
 o AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id) rn FROM lut WHERE status='PUBLISHED')
 SELECT s.i+@base AS nid, o.id AS oid FROM s JOIN o ON o.rn=1+MOD(s.i,@p);
INSERT INTO lut(id,slug,title,description,creator_id,style,is_premium,status,cover_url,preview_type,before_url,after_url,preview_video_url,file_key,file_size_kb,lut_size,download_count,published_time)
 SELECT nid,CONCAT(slug,'-',nid),CONCAT(title,' ',nid),description,1+MOD(nid,7),style,is_premium,status,cover_url,preview_type,before_url,after_url,preview_video_url,file_key,file_size_kb,lut_size,MOD(nid*37,500),published_time FROM _m JOIN lut ON lut.id=oid;
INSERT INTO lut_tag SELECT nid,tag FROM _m JOIN lut_tag ON lut_id=oid;
INSERT INTO lut_category_map SELECT nid,category_id FROM _m JOIN lut_category_map ON lut_id=oid;
INSERT INTO lut_color_feature(lut_id,brightness,contrast,saturation,warmth,tint,shadow_a,shadow_b,highlight_a,highlight_b,is_mono)
 SELECT nid,brightness+0.05*(RAND(1)-.5),contrast+0.2*(RAND(2)-.5),saturation+0.2*(RAND(3)-.5),warmth+4*(RAND(4)-.5),tint+2*(RAND(5)-.5),shadow_a+2*(RAND(6)-.5),shadow_b+2*(RAND(7)-.5),highlight_a+2*(RAND(8)-.5),highlight_b+2*(RAND(9)-.5),is_mono FROM _m JOIN lut_color_feature ON lut_id=oid;
DROP TABLE _m;
ANALYZE TABLE lut;
SELECT '$1',COUNT(*) FROM lut WHERE status='PUBLISHED';
SQL
